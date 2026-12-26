import {
  assembleStartingPot,
  averagePostedCashFlow,
  convertHoldingValue,
  convertMoney,
  createMoney,
  createRateRatio,
  isCurrencyCode,
  parsePlanningDate,
  selectRate,
  selectSecurityPrice,
  valueHolding,
  type DatedRate,
  type DatedSecurityPrice,
  type PostedCashFlowRow,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError, rethrowDatabaseError } from './errors.js';
import { asDateOnly, toDatedRate, type RateRow } from './fx.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

const scenarioSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['goal', 'retirement']),
  runCurrency: z.string().optional(),
  targetAmountMinor: z.number().int().nonnegative().nullable().optional(),
  targetOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  retirementOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  retirementSpendingMinor: z.number().int().nonnegative().nullable().optional(),
  retirementIncomeMinor: z.number().int().nonnegative().nullable().optional(),
  planUntilOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  monthlyIncomeOverrideMinor: z.number().int().nullable().optional(),
  monthlySpendingOverrideMinor: z.number().int().nullable().optional(),
  returnBps: z.number().int(),
  volatilityBps: z.number().int().nonnegative(),
  inflationBps: z.number().int(),
  seed: z.number().int().optional(),
});

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

type ScenarioRow = {
  id: string;
  name: string;
  kind: 'goal' | 'retirement';
  runCurrency: string;
  targetAmountMinor: string | number | null;
  targetOn: Date | string | null;
  retirementOn: Date | string | null;
  retirementSpendingMinor: string | number | null;
  retirementIncomeMinor: string | number | null;
  planUntilOn: Date | string | null;
  monthlyIncomeOverrideMinor: string | number | null;
  monthlySpendingOverrideMinor: string | number | null;
  returnBps: number;
  volatilityBps: number;
  inflationBps: number;
  seed: number;
};

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

function asNullableInteger(value: string | number | null): number | null {
  return value == null ? null : asSafeInteger(value);
}

function asNullableDate(value: Date | string | null): string | null {
  return value == null ? null : asDateOnly(value);
}

function inCompleteMonthWindow(postedOn: string, todayOn: string): boolean {
  const posted = postedOn.slice(0, 7);
  const today = todayOn.slice(0, 7);
  const [year, month] = today.split('-').map(Number);
  const last = new Date(Date.UTC(year ?? 2026, (month ?? 1) - 2, 1));
  const start = new Date(
    Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - 11, 1),
  );
  const startKey = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
  const lastKey = `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, '0')}`;
  return posted >= startKey && posted <= lastKey;
}

function historicalHoldingPoints(input: {
  todayOn: string;
  runCurrency: string;
  rates: DatedRate[];
  lots: Array<{
    securityId: string;
    remainingQuantityScale: number;
    remainingCostMinor: number;
    currency: string;
  }>;
  prices: DatedSecurityPrice[];
}): Array<{ on: string; valueMinor: number }> {
  const dates = [
    ...new Set(
      input.prices
        .filter((price) => price.effectiveOn <= input.todayOn)
        .map((price) => price.effectiveOn),
    ),
  ].sort();
  const points: Array<{ on: string; valueMinor: number }> = [];
  for (const on of dates) {
    let valueMinor = 0;
    let complete = input.lots.length > 0;
    for (const lot of input.lots) {
      const price = selectSecurityPrice(input.prices, lot.securityId, on);
      const valued = valueHolding({
        securityId: lot.securityId,
        remainingQuantityScale: lot.remainingQuantityScale,
        remainingCostMinor: lot.remainingCostMinor,
        currency: lot.currency,
        price: price
          ? {
              numerator: price.numerator,
              denominator: price.denominator,
              currency: price.currency,
            }
          : null,
      });
      if (valued.status !== 'valued') {
        complete = false;
        break;
      }
      try {
        valueMinor += convertCurrent(
          valued.marketValueMinor,
          valued.currency,
          input.runCurrency,
          input.rates,
          on,
        );
      } catch {
        complete = false;
        break;
      }
    }
    if (complete) {
      points.push({ on, valueMinor });
    }
  }
  return points;
}

async function ownerPrefs(database: Pool, userId: string) {
  const preference = await database.query<{
    primaryCurrency: string;
    timeZone: string;
  }>('SELECT "primaryCurrency", "timeZone" FROM "user" WHERE id = $1', [
    userId,
  ]);
  const timeZone = preference.rows[0]?.timeZone ?? 'Asia/Colombo';
  return {
    currency: preference.rows[0]?.primaryCurrency ?? 'LKR',
    todayOn: new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()),
  };
}

function serializeScenario(row: ScenarioRow) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    runCurrency: row.runCurrency,
    targetAmountMinor: asNullableInteger(row.targetAmountMinor),
    targetOn: asNullableDate(row.targetOn),
    retirementOn: asNullableDate(row.retirementOn),
    retirementSpendingMinor: asNullableInteger(row.retirementSpendingMinor),
    retirementIncomeMinor: asNullableInteger(row.retirementIncomeMinor),
    planUntilOn: asNullableDate(row.planUntilOn),
    monthlyIncomeOverrideMinor: asNullableInteger(
      row.monthlyIncomeOverrideMinor,
    ),
    monthlySpendingOverrideMinor: asNullableInteger(
      row.monthlySpendingOverrideMinor,
    ),
    returnBps: row.returnBps,
    volatilityBps: row.volatilityBps,
    inflationBps: row.inflationBps,
    seed: row.seed,
  };
}

function validateScenarioInput(
  input: z.infer<typeof scenarioSchema>,
  todayOn: string,
): string | null {
  try {
    if (input.kind === 'goal') {
      if (input.targetAmountMinor == null || !input.targetOn) {
        return 'Goal scenario needs a target amount and target date';
      }
      parsePlanningDate(input.targetOn);
    } else {
      if (
        !input.retirementOn ||
        input.retirementSpendingMinor == null ||
        !input.planUntilOn
      ) {
        return 'Retirement scenario needs a retirement date, spending, and plan-until date';
      }
      parsePlanningDate(input.retirementOn);
      parsePlanningDate(input.planUntilOn);
    }
  } catch {
    return 'Scenario dates are invalid';
  }
  const endOn = input.kind === 'goal' ? input.targetOn! : input.planUntilOn!;
  const todayMs = Date.parse(`${todayOn}T00:00:00.000Z`);
  const endMs = Date.parse(`${endOn}T00:00:00.000Z`);
  if (endMs - todayMs > (50 * 365 + 12) * 86_400_000) {
    return 'End date is more than 50 years from today';
  }
  return null;
}

async function loadRates(database: Pool, userId: string): Promise<DatedRate[]> {
  const rates = await database.query<RateRow>(
    `SELECT id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt"
     FROM "fx_rate" WHERE "userId" = $1`,
    [userId],
  );
  return rates.rows.map(toDatedRate);
}

function convertCurrent(
  amountMinor: number,
  currency: string,
  runCurrency: string,
  rates: DatedRate[],
  todayOn: string,
): number {
  if (currency === runCurrency) {
    return amountMinor;
  }
  const selected = selectRate(rates, currency, runCurrency, todayOn);
  if (!selected) {
    throw new Error('Missing FX rate for a foreign amount');
  }
  return convertMoney(
    createMoney(amountMinor, currency),
    runCurrency,
    createRateRatio(
      selected.baseCurrency,
      selected.quoteCurrency,
      selected.numerator,
      selected.denominator,
    ),
  ).amountMinor;
}

function convertPosted(
  amountMinor: number,
  currency: string,
  runCurrency: string,
  snapshot: {
    baseCurrency: string;
    quoteCurrency: string;
    numerator: number;
    denominator: number;
  } | null,
): number {
  if (currency === runCurrency) {
    return amountMinor;
  }
  if (!snapshot) {
    throw new Error('Missing FX rate for a foreign amount');
  }
  return convertMoney(
    createMoney(amountMinor, currency),
    runCurrency,
    createRateRatio(
      snapshot.baseCurrency,
      snapshot.quoteCurrency,
      snapshot.numerator,
      snapshot.denominator,
    ),
  ).amountMinor;
}

async function loadSnapshot(
  database: Pool,
  userId: string,
  workspaceId: string,
  scenario: ReturnType<typeof serializeScenario>,
) {
  const prefs = await ownerPrefs(database, userId);
  const rates = await loadRates(database, userId);
  const accounts = await database.query<{
    id: string;
    kind: 'bank' | 'cash' | 'credit_card';
    currency: string;
  }>(
    `SELECT id, kind, currency FROM "financial_account"
     WHERE "workspaceId" = $1 AND archived = false`,
    [workspaceId],
  );
  const postings = await database.query<{
    accountId: string;
    accountType: string;
    currency: string;
    direction: string;
    amountMinor: string | number;
  }>(
    `SELECT fa.id AS "accountId", la.type AS "accountType", fa.currency,
            posted.direction, posted."amountMinor"
     FROM "financial_account" fa
     JOIN "ledger_account" la ON la.id = fa."ledgerAccountId"
     JOIN "posting" posted ON posted."ledgerAccountId" = la.id
     JOIN "journal_entry" journal
       ON journal.id = posted."journalId"
      AND journal.status = 'posted'
      AND journal."workspaceId" = fa."workspaceId"
     WHERE fa."workspaceId" = $1 AND fa.archived = false
       AND fa.kind IN ('bank', 'cash')`,
    [workspaceId],
  );

  const balances = new Map<string, number>();
  for (const account of accounts.rows) {
    if (account.kind === 'bank' || account.kind === 'cash') {
      balances.set(account.id, 0);
    }
  }
  for (const posting of postings.rows) {
    const signed =
      posting.accountType === 'liability'
        ? posting.direction === 'credit'
          ? asSafeInteger(posting.amountMinor)
          : -asSafeInteger(posting.amountMinor)
        : posting.direction === 'debit'
          ? asSafeInteger(posting.amountMinor)
          : -asSafeInteger(posting.amountMinor);
    balances.set(
      posting.accountId,
      (balances.get(posting.accountId) ?? 0) + signed,
    );
  }

  const cashAndBank = accounts.rows
    .filter((account) => account.kind === 'bank' || account.kind === 'cash')
    .map((account) => {
      const amountMinor = balances.get(account.id) ?? 0;
      return {
        id: account.id,
        amountMinor,
        currency: account.currency,
        convertedMinor: convertCurrent(
          amountMinor,
          account.currency,
          scenario.runCurrency,
          rates,
          prefs.todayOn,
        ),
      };
    });

  const lots = await database.query<{
    securityId: string;
    name: string;
    quoteCurrency: string;
    remainingQuantityScale: string | number;
    remainingCostMinor: string | number;
    settlementAccountId: string;
  }>(
    `SELECT lot."securityId", sec.name, sec."quoteCurrency",
            SUM(lot."remainingQuantityScale") AS "remainingQuantityScale",
            SUM(lot."remainingCostMinor") AS "remainingCostMinor",
            port."settlementAccountId"
     FROM "holding_lot" lot
     JOIN "security" sec ON sec.id = lot."securityId"
     JOIN "investment_portfolio" port ON port.id = lot."portfolioId"
     WHERE lot."workspaceId" = $1 AND port.archived = false
     GROUP BY lot."securityId", sec.name, sec."quoteCurrency", port."settlementAccountId"`,
    [workspaceId],
  );
  const prices = await database.query<{
    securityId: string;
    effectiveOn: Date | string;
    numerator: string | number;
    denominator: string | number;
    currency: string;
    source: 'manual' | 'csv_import';
    recordedAt: Date | string;
  }>(
    `SELECT "securityId", "effectiveOn", numerator, denominator, currency, source, "recordedAt"
     FROM "security_price" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const datedPrices: DatedSecurityPrice[] = prices.rows.map((row) => ({
    securityId: row.securityId,
    effectiveOn: asDateOnly(row.effectiveOn),
    numerator: asSafeInteger(row.numerator),
    denominator: asSafeInteger(row.denominator),
    currency: row.currency,
    source: row.source,
    recordedAt:
      typeof row.recordedAt === 'string'
        ? row.recordedAt
        : row.recordedAt.toISOString(),
  }));

  const holdings = lots.rows
    .filter((lot) => asSafeInteger(lot.remainingQuantityScale) > 0)
    .map((lot) => {
      const price = selectSecurityPrice(
        datedPrices,
        lot.securityId,
        prefs.todayOn,
      );
      const valued = valueHolding({
        securityId: lot.securityId,
        remainingQuantityScale: asSafeInteger(lot.remainingQuantityScale),
        remainingCostMinor: asSafeInteger(lot.remainingCostMinor),
        currency: lot.quoteCurrency,
        price: price
          ? {
              numerator: price.numerator,
              denominator: price.denominator,
              currency: price.currency,
            }
          : null,
      });
      if (valued.status !== 'valued') {
        return {
          id: lot.securityId,
          name: lot.name,
          valued: false,
          marketValueMinor: null,
          currency: lot.quoteCurrency,
          convertedMinor: null,
          settlementAccountId: lot.settlementAccountId,
        };
      }
      const selected =
        valued.currency === scenario.runCurrency
          ? null
          : selectRate(
              rates,
              valued.currency,
              scenario.runCurrency,
              prefs.todayOn,
            );
      const converted = convertHoldingValue({
        amountMinor: valued.marketValueMinor,
        currency: valued.currency,
        investmentsCurrency: scenario.runCurrency,
        rate: selected
          ? {
              baseCurrency: selected.baseCurrency,
              quoteCurrency: selected.quoteCurrency,
              numerator: selected.numerator,
              denominator: selected.denominator,
            }
          : null,
      });
      if (converted.status !== 'converted') {
        throw new Error('Missing FX rate for a foreign amount');
      }
      return {
        id: lot.securityId,
        name: lot.name,
        valued: true,
        marketValueMinor: valued.marketValueMinor,
        currency: valued.currency,
        convertedMinor: converted.amountMinor,
        settlementAccountId: lot.settlementAccountId,
      };
    });

  const pot = assembleStartingPot({
    runCurrency: scenario.runCurrency,
    cashAndBank,
    holdings,
  });

  const transactions = await database.query<{
    date: Date | string;
    source: string;
    transferId: string | null;
    originalAmountMinor: string | number;
    originalCurrency: string;
    reversed: boolean;
    excludedFromReport: boolean;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
    categoryId: string | null;
    categoryName: string | null;
  }>(
    `SELECT j.date, j.source, t."transferId", t."originalAmountMinor",
            t."originalCurrency", t.reversed, t."excludedFromReport",
            j."fxBaseCurrency", j."fxQuoteCurrency", j."fxNumerator",
            j."fxDenominator", t."categoryId", c.name AS "categoryName"
     FROM "ledger_transaction" t
     JOIN "journal_entry" j ON j.id = t."journalId"
     LEFT JOIN "category" c ON c.id = t."categoryId"
     WHERE t."workspaceId" = $1 AND j.status = 'posted'`,
    [workspaceId],
  );

  const rows: PostedCashFlowRow[] = [];
  const categorySpend = new Map<string, number>();
  for (const row of transactions.rows) {
    const source =
      row.transferId || row.source === 'transfer'
        ? 'transfer'
        : row.source === 'card_payment'
          ? 'card_payment'
          : row.source === 'income' || row.source === 'refund'
            ? 'income'
            : row.source === 'expense'
              ? 'expense'
              : 'transfer';
    const snapshot =
      row.fxBaseCurrency &&
      row.fxQuoteCurrency &&
      row.fxNumerator != null &&
      row.fxDenominator != null
        ? {
            baseCurrency: row.fxBaseCurrency,
            quoteCurrency: row.fxQuoteCurrency,
            numerator: asSafeInteger(row.fxNumerator),
            denominator: asSafeInteger(row.fxDenominator),
          }
        : null;
    if (source !== 'income' && source !== 'expense') {
      rows.push({
        postedOn: asDateOnly(row.date),
        kind: source,
        amountMinor: asSafeInteger(row.originalAmountMinor),
        reversed: row.reversed,
        excludedFromReport: row.excludedFromReport,
      });
      continue;
    }
    const amountMinor = convertPosted(
      asSafeInteger(row.originalAmountMinor),
      row.originalCurrency,
      scenario.runCurrency,
      snapshot,
    );
    rows.push({
      postedOn: asDateOnly(row.date),
      kind: source,
      amountMinor,
      reversed: row.reversed,
      excludedFromReport: row.excludedFromReport,
    });
    if (
      source === 'expense' &&
      !row.reversed &&
      !row.excludedFromReport &&
      row.categoryName &&
      inCompleteMonthWindow(asDateOnly(row.date), prefs.todayOn)
    ) {
      categorySpend.set(
        row.categoryName,
        (categorySpend.get(row.categoryName) ?? 0) + amountMinor,
      );
    }
  }

  const averages = averagePostedCashFlow({
    todayOn: prefs.todayOn,
    overrideIncomeMinor: scenario.monthlyIncomeOverrideMinor,
    overrideSpendingMinor: scenario.monthlySpendingOverrideMinor,
    rows,
  });

  const loans = await database.query<{
    id: string;
    remainingPrincipalMinor: string | number;
    paymentMinor: string | number;
    currency: string;
    archived: boolean;
  }>(
    `SELECT id, "remainingPrincipalMinor", "paymentMinor", currency, archived
     FROM "loan" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const unpaid = await database.query<{
    loanId: string;
    dueOn: Date | string;
  }>(
    `SELECT "loanId", "dueOn" FROM "loan_payment"
     WHERE "workspaceId" = $1 AND status = 'unpaid'
     ORDER BY "dueOn", id`,
    [workspaceId],
  );
  const cards = await database.query<{
    id: string;
    currency: string;
    balanceMinor: string | number;
  }>(
    `SELECT fa.id, fa.currency,
            COALESCE(SUM(
              CASE
                WHEN posted.id IS NULL THEN 0
                WHEN posted.direction = 'credit' THEN posted."amountMinor"
                ELSE -posted."amountMinor"
              END
            ), 0) AS "balanceMinor"
     FROM "financial_account" fa
     JOIN "ledger_account" la ON la.id = fa."ledgerAccountId"
     LEFT JOIN "posting" posted
       ON posted."ledgerAccountId" = la.id
      AND EXISTS (
        SELECT 1 FROM "journal_entry" journal
        WHERE journal.id = posted."journalId"
          AND journal.status = 'posted'
          AND journal."workspaceId" = fa."workspaceId"
      )
     WHERE fa."workspaceId" = $1 AND fa.archived = false AND fa.kind = 'credit_card'
     GROUP BY fa.id, fa.currency`,
    [workspaceId],
  );
  const terms = await database.query<{
    financialAccountId: string;
    minimumPaymentMinor: string | number;
    nextDueOn: Date | string;
    currency: string;
  }>(
    `SELECT "financialAccountId", "minimumPaymentMinor", "nextDueOn", currency
     FROM "card_payoff_term" WHERE "workspaceId" = $1`,
    [workspaceId],
  );

  const debts = [];
  for (const loan of loans.rows) {
    if (loan.archived || asSafeInteger(loan.remainingPrincipalMinor) <= 0) {
      continue;
    }
    const next = unpaid.rows.find((row) => row.loanId === loan.id);
    debts.push({
      paymentMinor: convertCurrent(
        asSafeInteger(loan.paymentMinor),
        loan.currency,
        scenario.runCurrency,
        rates,
        prefs.todayOn,
      ),
      remainingMinor: convertCurrent(
        asSafeInteger(loan.remainingPrincipalMinor),
        loan.currency,
        scenario.runCurrency,
        rates,
        prefs.todayOn,
      ),
      nextDueOn: next ? asDateOnly(next.dueOn) : prefs.todayOn,
    });
  }
  for (const card of cards.rows) {
    if (asSafeInteger(card.balanceMinor) <= 0) {
      continue;
    }
    const term = terms.rows.find((row) => row.financialAccountId === card.id);
    if (!term) {
      throw new Error('Card terms are missing');
    }
    debts.push({
      paymentMinor: convertCurrent(
        asSafeInteger(term.minimumPaymentMinor),
        term.currency,
        scenario.runCurrency,
        rates,
        prefs.todayOn,
      ),
      remainingMinor: convertCurrent(
        asSafeInteger(card.balanceMinor),
        card.currency,
        scenario.runCurrency,
        rates,
        prefs.todayOn,
      ),
      nextDueOn: asDateOnly(term.nextDueOn),
    });
  }

  const endOn =
    scenario.kind === 'goal' ? scenario.targetOn : scenario.planUntilOn;
  if (!endOn) {
    throw new Error('Scenario end date is missing');
  }

  return {
    scenario,
    todayOn: prefs.todayOn,
    endOn,
    pathCount: 1000 as const,
    startPotMinor: pot.startPotMinor,
    unvaluedHoldings: pot.unvaluedHoldings,
    monthlyIncomeMinor: averages.monthlyIncomeMinor,
    monthlySpendingMinor: averages.monthlySpendingMinor,
    retirementIncomeMinor: scenario.retirementIncomeMinor ?? 0,
    debts,
    categorySpend: [...categorySpend.entries()].map(([name, amountMinor]) => ({
      name,
      amountMinor,
    })),
    historicalPoints: historicalHoldingPoints({
      todayOn: prefs.todayOn,
      runCurrency: scenario.runCurrency,
      rates,
      lots: lots.rows
        .filter((lot) => asSafeInteger(lot.remainingQuantityScale) > 0)
        .map((lot) => ({
          securityId: lot.securityId,
          remainingQuantityScale: asSafeInteger(lot.remainingQuantityScale),
          remainingCostMinor: asSafeInteger(lot.remainingCostMinor),
          currency: lot.quoteCurrency,
        })),
      prices: datedPrices,
    }),
    journal: null,
  };
}

export async function loadOwnerLongTermExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const rows = await database.query<ScenarioRow>(
    `SELECT id, name, kind, "runCurrency", "targetAmountMinor", "targetOn",
            "retirementOn", "retirementSpendingMinor", "retirementIncomeMinor",
            "planUntilOn", "monthlyIncomeOverrideMinor",
            "monthlySpendingOverrideMinor", "returnBps", "volatilityBps",
            "inflationBps", seed
     FROM "long_term_scenario" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  return { longTermScenarios: rows.rows.map(serializeScenario) };
}

export function registerLongTermPlanningRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, requireEnrolledSession } = options;

  app.get('/api/planning/scenarios', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Long-term planning is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Long-term planning is unavailable', 404),
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<ScenarioRow>(
      `SELECT id, name, kind, "runCurrency", "targetAmountMinor", "targetOn",
              "retirementOn", "retirementSpendingMinor", "retirementIncomeMinor",
              "planUntilOn", "monthlyIncomeOverrideMinor",
              "monthlySpendingOverrideMinor", "returnBps", "volatilityBps",
              "inflationBps", seed
       FROM "long_term_scenario" WHERE "workspaceId" = $1 ORDER BY name, id`,
      [access.access.workspaceId],
    );
    return c.json({ scenarios: rows.rows.map(serializeScenario) });
  });

  app.post('/api/planning/scenarios', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Long-term planning is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Long-term planning is unavailable', 404),
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const parsed = scenarioSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Scenario is invalid', 400);
    }
    const prefs = await ownerPrefs(database, result.session.user.id);
    const runCurrency = parsed.data.runCurrency ?? prefs.currency;
    if (!isCurrencyCode(runCurrency)) {
      return jsonError('invalid_request', 'Scenario currency is invalid', 400);
    }
    const invalid = validateScenarioInput(parsed.data, prefs.todayOn);
    if (invalid) {
      return jsonError('invalid_request', invalid, 400);
    }
    const id = crypto.randomUUID();
    const seed =
      parsed.data.seed ?? Math.floor(Math.random() * 2_147_483_647) + 1;
    await database.query(
      `INSERT INTO "long_term_scenario"
        (id, "userId", "workspaceId", name, kind, "runCurrency",
         "targetAmountMinor", "targetOn", "retirementOn",
         "retirementSpendingMinor", "retirementIncomeMinor", "planUntilOn",
         "monthlyIncomeOverrideMinor", "monthlySpendingOverrideMinor",
         "returnBps", "volatilityBps", "inflationBps", seed)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        id,
        result.session.user.id,
        access.access.workspaceId,
        parsed.data.name,
        parsed.data.kind,
        runCurrency,
        parsed.data.targetAmountMinor ?? null,
        parsed.data.targetOn ?? null,
        parsed.data.retirementOn ?? null,
        parsed.data.retirementSpendingMinor ?? null,
        parsed.data.retirementIncomeMinor ?? null,
        parsed.data.planUntilOn ?? null,
        parsed.data.monthlyIncomeOverrideMinor ?? null,
        parsed.data.monthlySpendingOverrideMinor ?? null,
        parsed.data.returnBps,
        parsed.data.volatilityBps,
        parsed.data.inflationBps,
        seed,
      ],
    );
    await database.query(
      `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        result.session.user.id,
        access.access.workspaceId,
        result.session.user.id,
        'planning.scenario.save',
        'long_term_scenario',
        id,
      ],
    );
    return c.json({
      id,
      ...parsed.data,
      runCurrency,
      seed,
    });
  });

  app.put('/api/planning/scenarios/:id', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Long-term planning is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Long-term planning is unavailable', 404),
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const parsed = scenarioSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Scenario is invalid', 400);
    }
    const prefs = await ownerPrefs(database, result.session.user.id);
    const runCurrency = parsed.data.runCurrency ?? prefs.currency;
    if (!isCurrencyCode(runCurrency)) {
      return jsonError('invalid_request', 'Scenario currency is invalid', 400);
    }
    const invalid = validateScenarioInput(parsed.data, prefs.todayOn);
    if (invalid) {
      return jsonError('invalid_request', invalid, 400);
    }
    const existing = await database.query<{ id: string; seed: number }>(
      `SELECT id, seed FROM "long_term_scenario"
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), access.access.workspaceId],
    );
    if (!existing.rows[0]) {
      return jsonError('not_found', 'Scenario is unavailable', 404);
    }
    const seed = parsed.data.seed ?? existing.rows[0].seed;
    await database.query(
      `UPDATE "long_term_scenario"
       SET name = $1, kind = $2, "runCurrency" = $3, "targetAmountMinor" = $4,
           "targetOn" = $5, "retirementOn" = $6, "retirementSpendingMinor" = $7,
           "retirementIncomeMinor" = $8, "planUntilOn" = $9,
           "monthlyIncomeOverrideMinor" = $10, "monthlySpendingOverrideMinor" = $11,
           "returnBps" = $12, "volatilityBps" = $13, "inflationBps" = $14,
           seed = $15, "updatedAt" = CURRENT_TIMESTAMP
       WHERE id = $16 AND "workspaceId" = $17`,
      [
        parsed.data.name,
        parsed.data.kind,
        runCurrency,
        parsed.data.targetAmountMinor ?? null,
        parsed.data.targetOn ?? null,
        parsed.data.retirementOn ?? null,
        parsed.data.retirementSpendingMinor ?? null,
        parsed.data.retirementIncomeMinor ?? null,
        parsed.data.planUntilOn ?? null,
        parsed.data.monthlyIncomeOverrideMinor ?? null,
        parsed.data.monthlySpendingOverrideMinor ?? null,
        parsed.data.returnBps,
        parsed.data.volatilityBps,
        parsed.data.inflationBps,
        seed,
        existing.rows[0].id,
        access.access.workspaceId,
      ],
    );
    await database.query(
      `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        result.session.user.id,
        access.access.workspaceId,
        result.session.user.id,
        'planning.scenario.save',
        'long_term_scenario',
        existing.rows[0].id,
      ],
    );
    return c.json({
      id: existing.rows[0].id,
      ...parsed.data,
      runCurrency,
      seed,
    });
  });

  app.get('/api/planning/scenarios/:id/snapshot', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Long-term planning is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Long-term planning is unavailable', 404),
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<ScenarioRow>(
      `SELECT id, name, kind, "runCurrency", "targetAmountMinor", "targetOn",
              "retirementOn", "retirementSpendingMinor", "retirementIncomeMinor",
              "planUntilOn", "monthlyIncomeOverrideMinor",
              "monthlySpendingOverrideMinor", "returnBps", "volatilityBps",
              "inflationBps", seed
       FROM "long_term_scenario"
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), access.access.workspaceId],
    );
    if (!rows.rows[0]) {
      return jsonError('not_found', 'Scenario is unavailable', 404);
    }
    try {
      return c.json(
        await loadSnapshot(
          database,
          result.session.user.id,
          access.access.workspaceId,
          serializeScenario(rows.rows[0]),
        ),
      );
    } catch (error) {
      rethrowDatabaseError(error);
      const message =
        error instanceof Error ? error.message : 'Scenario snapshot is invalid';
      return jsonError('invalid_request', message, 400);
    }
  });
}
