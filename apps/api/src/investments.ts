import {
  allocateHoldings,
  applySplit,
  buildInvestmentBuyJournal,
  buildInvestmentDividendJournal,
  buildInvestmentFeeJournal,
  buildInvestmentSellJournal,
  compareBenchmark,
  consumeFifoLots,
  convertHoldingValue,
  createConversionSnapshot,
  createMoney,
  isCurrencyCode,
  moneyWeightedReturn,
  parseQuantityDecimal,
  parseUnitPriceDecimal,
  selectRate,
  selectSecurityPrice,
  timeWeightedReturn,
  valueHolding,
  type ConversionSnapshot,
  type DatedRate,
  type DatedSecurityPrice,
  type HoldingLot,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError, rethrowDatabaseError } from './errors.js';
import { asDateOnly, toDatedRate, type RateRow } from './fx.js';
import {
  ensureSystemAccounts,
  persistPostedJournal,
  resolvePostingRate,
  type Queryable,
} from './ledger.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const portfolioCreateSchema = z.object({
  name: z.string().trim().min(1),
  settlementAccountId: z.string().min(1),
  quoteCurrency: z.string().optional(),
});

const securityCreateSchema = z.object({
  name: z.string().trim().min(1),
  ticker: z.string().trim().min(1).optional(),
  quoteCurrency: z.string().optional(),
});

const priceCreateSchema = z.object({
  securityId: z.string().min(1),
  price: z.string().min(1),
  effectiveOn: dateSchema,
});

const csvSchema = z.object({
  csv: z.string().min(1),
});

const tradeSchema = z.object({
  portfolioId: z.string().min(1),
  securityId: z.string().min(1).optional(),
  kind: z.enum(['buy', 'sell', 'dividend', 'fee', 'split']),
  tradeOn: dateSchema,
  quantity: z.string().optional(),
  cashAmountMinor: z.number().int().nonnegative().optional(),
  splitNumerator: z.number().int().positive().optional(),
  splitDenominator: z.number().int().positive().optional(),
});

const benchmarkCreateSchema = z.object({
  name: z.string().trim().min(1),
  points: z
    .array(
      z.object({
        effectiveOn: dateSchema,
        value: z.number().int().positive(),
      }),
    )
    .min(1),
});

const INVESTMENT_SYSTEM_ACCOUNTS = [
  {
    key: 'investment_dividend_income',
    name: 'Investment dividend income',
    type: 'income',
  },
  {
    key: 'investment_fee_expense',
    name: 'Investment fee expense',
    type: 'expense',
  },
  {
    key: 'investment_realised_gain',
    name: 'Realised investment gain',
    type: 'income',
  },
  {
    key: 'investment_realised_loss',
    name: 'Realised investment loss',
    type: 'expense',
  },
] as const;

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Value exceeds safe integer range');
  }
  return parsed;
}

type TradeReplayRow = {
  id: string;
  securityId: string | null;
  kind: string;
  tradeOn: Date | string;
  quantityScale: string | number;
  cashAmountMinor: string | number;
  splitNumerator: string | number | null;
  splitDenominator: string | number | null;
  createdAt: Date | string;
};

type ValuedPortfolio = {
  valueMinor: number | null;
  holdings: Array<Record<string, unknown>>;
  allocation: ReturnType<typeof allocateHoldings>;
};

async function postingSnapshot(
  database: Pool,
  userId: string,
  currency: string,
  date: string,
  amountMinor: number,
): Promise<ConversionSnapshot | undefined> {
  const primaryCurrency = await ownerCurrency(database, userId);
  if (currency === primaryCurrency || amountMinor === 0) {
    return undefined;
  }
  const resolved = await resolvePostingRate(
    database,
    userId,
    currency,
    primaryCurrency,
    date,
  );
  if (!resolved) {
    return undefined;
  }
  return createConversionSnapshot({
    original: createMoney(amountMinor, currency),
    targetCurrency: primaryCurrency,
    rate: resolved.rate,
    source: resolved.source,
    effectiveOn: resolved.effectiveOn,
  });
}

function replayLots(
  trades: TradeReplayRow[],
  asOf: string,
): Map<string, HoldingLot[]> {
  const lotsBySecurity = new Map<string, HoldingLot[]>();
  for (const trade of trades) {
    const tradeOn = asDateOnly(trade.tradeOn);
    if (tradeOn > asOf || !trade.securityId) {
      continue;
    }
    const current = lotsBySecurity.get(trade.securityId) ?? [];
    if (trade.kind === 'buy') {
      const quantityScale = asSafeInteger(trade.quantityScale);
      lotsBySecurity.set(trade.securityId, [
        ...current,
        {
          id: trade.id,
          remainingQuantityScale: quantityScale,
          remainingCostMinor: asSafeInteger(trade.cashAmountMinor),
        },
      ]);
      continue;
    }
    if (trade.kind === 'sell') {
      const consumed = consumeFifoLots(
        current,
        asSafeInteger(trade.quantityScale),
      );
      lotsBySecurity.set(trade.securityId, consumed.lots);
      continue;
    }
    if (
      trade.kind === 'split' &&
      trade.splitNumerator &&
      trade.splitDenominator
    ) {
      lotsBySecurity.set(
        trade.securityId,
        applySplit(
          current,
          asSafeInteger(trade.splitNumerator),
          asSafeInteger(trade.splitDenominator),
        ),
      );
    }
  }
  return lotsBySecurity;
}

async function loadPortfolioTrades(
  database: Pool,
  workspaceId: string,
  portfolioId: string,
): Promise<TradeReplayRow[]> {
  const trades = await database.query<TradeReplayRow>(
    `SELECT id, "securityId", kind, "tradeOn", "quantityScale", "cashAmountMinor",
            "splitNumerator", "splitDenominator", "createdAt"
     FROM "investment_transaction"
     WHERE "workspaceId" = $1 AND "portfolioId" = $2
     ORDER BY "tradeOn", "createdAt", id`,
    [workspaceId, portfolioId],
  );
  return trades.rows;
}

async function valuePortfolioAsOf(
  database: Pool,
  userId: string,
  workspaceId: string,
  quoteCurrency: string,
  asOf: string,
  trades: TradeReplayRow[],
): Promise<ValuedPortfolio> {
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
  const investmentsCurrency = await ownerCurrency(database, userId);
  const rates = await database.query<RateRow>(
    `SELECT id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt"
     FROM "fx_rate" WHERE "userId" = $1`,
    [userId],
  );
  const datedRates: DatedRate[] = rates.rows.map(toDatedRate);
  const holdings = [];
  const allocationInput = [];
  let missingValuation = false;
  for (const [securityId, lots] of replayLots(trades, asOf)) {
    const remainingQuantityScale = lots.reduce(
      (sum, lot) => sum + lot.remainingQuantityScale,
      0,
    );
    const remainingCostMinor = lots.reduce(
      (sum, lot) => sum + lot.remainingCostMinor,
      0,
    );
    if (remainingQuantityScale <= 0) {
      continue;
    }
    const price = selectSecurityPrice(datedPrices, securityId, asOf);
    const valued = valueHolding({
      securityId,
      remainingQuantityScale,
      remainingCostMinor,
      currency: quoteCurrency,
      price: price
        ? {
            numerator: price.numerator,
            denominator: price.denominator,
            currency: price.currency,
          }
        : null,
    });
    let converted = null;
    if (valued.status === 'valued') {
      const selected =
        quoteCurrency === investmentsCurrency
          ? null
          : selectRate(datedRates, quoteCurrency, investmentsCurrency, asOf);
      converted = convertHoldingValue({
        amountMinor: valued.marketValueMinor,
        currency: valued.currency,
        investmentsCurrency,
        rate: selected
          ? {
              baseCurrency: selected.baseCurrency,
              quoteCurrency: selected.quoteCurrency,
              numerator: selected.numerator,
              denominator: selected.denominator,
            }
          : null,
      });
      if (converted.status === 'converted') {
        allocationInput.push({
          securityId,
          status: 'valued' as const,
          marketValueMinor: converted.amountMinor,
          currency: converted.currency,
        });
      } else {
        missingValuation = true;
        allocationInput.push({
          securityId,
          status: 'unvalued' as const,
          remainingCostMinor,
          currency: valued.currency,
        });
      }
    } else {
      missingValuation = true;
      allocationInput.push({
        securityId,
        status: 'unvalued' as const,
        remainingCostMinor: valued.remainingCostMinor,
        currency: valued.currency,
      });
    }
    holdings.push({
      securityId,
      remainingQuantityScale,
      remainingCostMinor,
      ...valued,
      converted,
    });
  }
  const allocation = allocateHoldings(allocationInput);
  return {
    valueMinor: missingValuation ? null : allocation.valuedTotalMinor,
    holdings,
    allocation,
  };
}

async function ownerCurrency(database: Pool, userId: string): Promise<string> {
  const preference = await database.query<{ primaryCurrency: string }>(
    'SELECT "primaryCurrency" FROM "user" WHERE id = $1',
    [userId],
  );
  return preference.rows[0]?.primaryCurrency ?? 'LKR';
}

async function audit(
  database: Queryable,
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  workspaceId?: string,
): Promise<void> {
  const scopedWorkspaceId = await workspaceIdForActor(
    database,
    userId,
    workspaceId,
  );
  await database.query(
    `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      crypto.randomUUID(),
      userId,
      scopedWorkspaceId,
      userId,
      action,
      entityType,
      entityId,
    ],
  );
}

async function ensureInvestmentAccounts(
  database: Queryable,
  userId: string,
  workspaceId: string,
): Promise<Record<(typeof INVESTMENT_SYSTEM_ACCOUNTS)[number]['key'], string>> {
  await ensureSystemAccounts(database as Pool, userId, workspaceId);
  const existing = await database.query<{ id: string; systemKey: string }>(
    'SELECT id, "systemKey" FROM "ledger_account" WHERE "workspaceId" = $1 AND system = true',
    [workspaceId],
  );
  const byKey = new Map(
    existing.rows.map((row) => [row.systemKey, row.id] as const),
  );
  for (const account of INVESTMENT_SYSTEM_ACCOUNTS) {
    if (byKey.has(account.key)) {
      continue;
    }
    const id = crypto.randomUUID();
    await database.query(
      'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system, "systemKey") VALUES ($1, $2, $3, $4, $5, true, $6)',
      [id, userId, workspaceId, account.name, account.type, account.key],
    );
    byKey.set(account.key, id);
  }
  return {
    investment_dividend_income: byKey.get('investment_dividend_income')!,
    investment_fee_expense: byKey.get('investment_fee_expense')!,
    investment_realised_gain: byKey.get('investment_realised_gain')!,
    investment_realised_loss: byKey.get('investment_realised_loss')!,
  };
}

async function loadLots(
  database: Queryable,
  workspaceId: string,
  portfolioId: string,
  securityId: string,
): Promise<HoldingLot[]> {
  const rows = await database.query<{
    id: string;
    remainingQuantityScale: string | number;
    remainingCostMinor: string | number;
  }>(
    `SELECT id, "remainingQuantityScale", "remainingCostMinor"
     FROM "holding_lot"
     WHERE "workspaceId" = $1 AND "portfolioId" = $2 AND "securityId" = $3
       AND "remainingQuantityScale" > 0
     ORDER BY "openedOn", "id"`,
    [workspaceId, portfolioId, securityId],
  );
  return rows.rows.map((row) => ({
    id: row.id,
    remainingQuantityScale: asSafeInteger(row.remainingQuantityScale),
    remainingCostMinor: asSafeInteger(row.remainingCostMinor),
  }));
}

async function persistLots(
  database: Queryable,
  workspaceId: string,
  lots: HoldingLot[],
  consumedIds: string[],
): Promise<void> {
  for (const id of consumedIds) {
    await database.query(
      `UPDATE "holding_lot"
       SET "remainingQuantityScale" = 0, "remainingCostMinor" = 0
       WHERE id = $1 AND "workspaceId" = $2`,
      [id, workspaceId],
    );
  }
  for (const lot of lots) {
    await database.query(
      `UPDATE "holding_lot"
       SET "remainingQuantityScale" = $1, "remainingCostMinor" = $2
       WHERE id = $3 AND "workspaceId" = $4`,
      [lot.remainingQuantityScale, lot.remainingCostMinor, lot.id, workspaceId],
    );
  }
}

function parsePriceCsv(csv: string): Array<{
  ticker: string;
  effectiveOn: string;
  price: string;
}> {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    throw new Error('Price CSV is empty');
  }
  const header = lines[0]!.toLowerCase();
  if (header !== 'ticker,effectiveon,price') {
    throw new Error('Price CSV header must be ticker,effectiveOn,price');
  }
  return lines.slice(1).map((line) => {
    const [ticker, effectiveOn, price] = line
      .split(',')
      .map((part) => part.trim());
    if (!ticker || !effectiveOn || !price) {
      throw new Error('Price CSV row is incomplete');
    }
    return { ticker, effectiveOn, price };
  });
}

export async function loadOwnerHoldings(
  database: Pool,
  userId: string,
  portfolioId: string,
  asOfQuery?: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const asOf =
    asOfQuery ??
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(
      new Date(),
    );
  const portfolio = await database.query<{
    quoteCurrency: string;
    settlementAccountId: string;
  }>(
    `SELECT "quoteCurrency", "settlementAccountId"
     FROM "investment_portfolio" WHERE id = $1 AND "workspaceId" = $2`,
    [portfolioId, workspaceId],
  );
  if (!portfolio.rows[0]) {
    return null;
  }
  const trades = await loadPortfolioTrades(database, workspaceId, portfolioId);
  const valued = await valuePortfolioAsOf(
    database,
    userId,
    workspaceId,
    portfolio.rows[0].quoteCurrency,
    asOf,
    trades,
  );
  const cash = await database.query<{ balanceMinor: string | number }>(
    `SELECT COALESCE(SUM(CASE WHEN p.direction = 'debit' THEN p."amountMinor" ELSE -p."amountMinor" END), 0) AS "balanceMinor"
     FROM "financial_account" fa
     JOIN "posting" p ON p."ledgerAccountId" = fa."ledgerAccountId"
     JOIN "journal_entry" j ON j.id = p."journalId"
     WHERE fa.id = $1 AND fa."workspaceId" = $2 AND j.status = 'posted'`,
    [portfolio.rows[0].settlementAccountId, workspaceId],
  );
  return {
    asOf,
    settlementCashMinor: asSafeInteger(cash.rows[0]?.balanceMinor ?? 0),
    holdings: valued.holdings,
    allocation: valued.allocation,
  };
}

export async function loadOwnerReturns(
  database: Pool,
  userId: string,
  portfolioId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const portfolio = await database.query<{ quoteCurrency: string }>(
    `SELECT "quoteCurrency"
     FROM "investment_portfolio" WHERE id = $1 AND "workspaceId" = $2`,
    [portfolioId, workspaceId],
  );
  if (!portfolio.rows[0]) {
    return null;
  }
  const trades = await loadPortfolioTrades(database, workspaceId, portfolioId);
  if (trades.length === 0) {
    return {
      twr: { status: 'unavailable' as const },
      mwr: { status: 'unavailable' as const },
    };
  }
  const cashFlowByDate = new Map<string, number>();
  for (const trade of trades) {
    const on = asDateOnly(trade.tradeOn);
    const cash = asSafeInteger(trade.cashAmountMinor);
    const current = cashFlowByDate.get(on) ?? 0;
    if (trade.kind === 'buy' || trade.kind === 'fee') {
      cashFlowByDate.set(on, current + cash);
    } else if (trade.kind === 'sell' || trade.kind === 'dividend') {
      cashFlowByDate.set(on, current - cash);
    }
  }
  if (cashFlowByDate.size === 0) {
    return {
      twr: { status: 'unavailable' as const },
      mwr: { status: 'unavailable' as const },
    };
  }
  const points = [];
  for (const [on, cashFlowMinor] of [...cashFlowByDate.entries()].sort()) {
    const valued = await valuePortfolioAsOf(
      database,
      userId,
      workspaceId,
      portfolio.rows[0].quoteCurrency,
      on,
      trades,
    );
    points.push({
      on,
      valueMinor: valued.valueMinor,
      cashFlowMinor,
    });
  }
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
  }).format(new Date());
  const current = await valuePortfolioAsOf(
    database,
    userId,
    workspaceId,
    portfolio.rows[0].quoteCurrency,
    today,
    trades,
  );
  points.push({
    on: today,
    valueMinor: current.valueMinor,
    cashFlowMinor: 0,
  });
  return {
    twr: timeWeightedReturn(points),
    mwr: moneyWeightedReturn(points),
  };
}

export async function loadOwnerInvestmentsExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const portfolios = await database.query(
    `SELECT id, name, "quoteCurrency", "settlementAccountId", "investmentAccountId", archived
     FROM "investment_portfolio" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  const securities = await database.query(
    `SELECT id, name, ticker, "quoteCurrency", "quantityScale"
     FROM "security" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  const prices = await database.query(
    `SELECT id, "securityId", "effectiveOn", numerator, denominator, currency, source, "recordedAt"
     FROM "security_price" WHERE "workspaceId" = $1 ORDER BY "effectiveOn", "recordedAt"`,
    [workspaceId],
  );
  const transactions = await database.query(
    `SELECT id, "portfolioId", "securityId", kind, "tradeOn", "quantityScale",
            "cashAmountMinor", currency, "splitNumerator", "splitDenominator", "journalId"
     FROM "investment_transaction" WHERE "workspaceId" = $1 ORDER BY "tradeOn", "createdAt"`,
    [workspaceId],
  );
  const lots = await database.query(
    `SELECT id, "portfolioId", "securityId", "openedByTransactionId",
            "originalQuantityScale", "remainingQuantityScale", "remainingCostMinor",
            currency, "openedOn"
     FROM "holding_lot" WHERE "workspaceId" = $1 ORDER BY "openedOn"`,
    [workspaceId],
  );
  const series = await database.query(
    `SELECT id, name FROM "benchmark_series" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  const points = await database.query(
    `SELECT id, "seriesId", "effectiveOn", value
     FROM "benchmark_point" WHERE "workspaceId" = $1 ORDER BY "effectiveOn"`,
    [workspaceId],
  );
  return {
    investmentPortfolios: portfolios.rows,
    securities: securities.rows,
    securityPrices: prices.rows.map((row) => ({
      ...row,
      effectiveOn: asDateOnly(row.effectiveOn as Date | string),
    })),
    investmentTransactions: transactions.rows.map((row) => ({
      ...row,
      tradeOn: asDateOnly(row.tradeOn as Date | string),
    })),
    holdingLots: lots.rows.map((row) => ({
      ...row,
      openedOn: asDateOnly(row.openedOn as Date | string),
    })),
    benchmarkSeries: series.rows.map((row: { id: string; name: string }) => ({
      ...row,
      points: points.rows
        .filter((point: { seriesId: string }) => point.seriesId === row.id)
        .map(
          (point: {
            id: string;
            effectiveOn: Date | string;
            value: string | number;
          }) => ({
            id: point.id,
            effectiveOn: asDateOnly(point.effectiveOn),
            value: asSafeInteger(point.value),
          }),
        ),
    })),
  };
}

export function registerInvestmentsRoutes(
  app: Hono,
  deps: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
) {
  const { database, requireEnrolledSession } = deps;

  async function scoped(headers: Headers, userId: string, write = false) {
    return requireWorkspaceAccess(
      database,
      headers,
      userId,
      jsonError('unavailable', 'Persistence is unavailable', 503),
      write,
    );
  }

  app.get('/api/investments/portfolios', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const rows = await database.query(
      `SELECT id, name, "quoteCurrency", "settlementAccountId", archived
       FROM "investment_portfolio" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
      [workspaceId],
    );
    return c.json({ portfolios: rows.rows });
  });

  app.post('/api/investments/portfolios', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = portfolioCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Portfolio details are invalid', 400);
    }
    const userId = result.session.user.id;
    const currency =
      parsed.data.quoteCurrency ?? (await ownerCurrency(database, userId));
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid', 'Portfolio currency is invalid', 400);
    }
    const settlement = await database.query<{
      id: string;
      kind: string;
      currency: string;
    }>(
      `SELECT id, kind, currency FROM "financial_account"
       WHERE id = $1 AND "workspaceId" = $2`,
      [parsed.data.settlementAccountId, workspaceId],
    );
    const account = settlement.rows[0];
    if (!account || (account.kind !== 'cash' && account.kind !== 'bank')) {
      return jsonError(
        'invalid',
        'Settlement account must be cash or bank',
        400,
      );
    }
    if (account.currency !== currency) {
      return jsonError(
        'invalid',
        'Portfolio currency must match the settlement account',
        400,
      );
    }
    await ensureInvestmentAccounts(database, userId, workspaceId);
    const investmentAccountId = crypto.randomUUID();
    await database.query(
      'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system, currency) VALUES ($1, $2, $3, $4, $5, false, $6)',
      [
        investmentAccountId,
        userId,
        workspaceId,
        'Portfolio holdings',
        'asset',
        currency,
      ],
    );
    const id = crypto.randomUUID();
    await database.query(
      `INSERT INTO "investment_portfolio"
        (id, "userId", "workspaceId", name, "quoteCurrency", "settlementAccountId", "investmentAccountId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        userId,
        workspaceId,
        parsed.data.name,
        currency,
        account.id,
        investmentAccountId,
      ],
    );
    await audit(
      database,
      userId,
      'investments.portfolio.create',
      'portfolio',
      id,
      workspaceId,
    );
    return c.json({
      id,
      name: parsed.data.name,
      quoteCurrency: currency,
      settlementAccountId: account.id,
    });
  });

  app.get('/api/investments/securities', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const rows = await database.query(
      `SELECT id, name, ticker, "quoteCurrency", "quantityScale"
       FROM "security" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
      [workspaceId],
    );
    return c.json({ securities: rows.rows });
  });

  app.post('/api/investments/securities', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = securityCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Security details are invalid', 400);
    }
    const userId = result.session.user.id;
    const currency =
      parsed.data.quoteCurrency ?? (await ownerCurrency(database, userId));
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid', 'Security currency is invalid', 400);
    }
    const id = crypto.randomUUID();
    try {
      await database.query(
        `INSERT INTO "security" (id, "userId", "workspaceId", name, ticker, "quoteCurrency")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          id,
          userId,
          workspaceId,
          parsed.data.name,
          parsed.data.ticker ?? null,
          currency,
        ],
      );
    } catch {
      return jsonError('conflict', 'Ticker is already in use', 409);
    }
    await audit(
      database,
      userId,
      'investments.security.create',
      'security',
      id,
      workspaceId,
    );
    return c.json({
      id,
      name: parsed.data.name,
      ticker: parsed.data.ticker ?? null,
      quoteCurrency: currency,
      quantityScale: 1_000_000,
    });
  });

  app.post('/api/investments/prices', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = priceCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Price details are invalid', 400);
    }
    const userId = result.session.user.id;
    const security = await database.query<{
      id: string;
      quoteCurrency: string;
    }>(
      'SELECT id, "quoteCurrency" FROM "security" WHERE id = $1 AND "workspaceId" = $2',
      [parsed.data.securityId, workspaceId],
    );
    const row = security.rows[0];
    if (!row) {
      return jsonError('not_found', 'Security not found', 404);
    }
    let ratio;
    try {
      ratio = parseUnitPriceDecimal(parsed.data.price, row.quoteCurrency);
    } catch {
      return jsonError('invalid', 'Price must be a positive decimal', 400);
    }
    const id = crypto.randomUUID();
    await database.query(
      `INSERT INTO "security_price"
        (id, "userId", "workspaceId", "securityId", "effectiveOn", numerator, denominator, currency, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'manual')`,
      [
        id,
        userId,
        workspaceId,
        row.id,
        parsed.data.effectiveOn,
        ratio.numerator,
        ratio.denominator,
        ratio.currency,
      ],
    );
    await audit(
      database,
      userId,
      'investments.price.create',
      'price',
      id,
      workspaceId,
    );
    return c.json({
      id,
      securityId: row.id,
      effectiveOn: parsed.data.effectiveOn,
      numerator: ratio.numerator,
      denominator: ratio.denominator,
      currency: ratio.currency,
      source: 'manual',
    });
  });

  app.post('/api/investments/prices/preview', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = csvSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Price CSV is invalid', 400);
    }
    let rows;
    try {
      rows = parsePriceCsv(parsed.data.csv);
    } catch (error) {
      return jsonError(
        'invalid',
        error instanceof Error ? error.message : 'Price CSV is invalid',
        400,
      );
    }
    const securities = await database.query<{
      id: string;
      ticker: string | null;
      quoteCurrency: string;
    }>(
      'SELECT id, ticker, "quoteCurrency" FROM "security" WHERE "workspaceId" = $1',
      [workspaceId],
    );
    const byTicker = new Map(
      securities.rows
        .filter((row) => row.ticker)
        .map((row) => [row.ticker!.toUpperCase(), row] as const),
    );
    const preview = rows.map((row) => {
      const security = byTicker.get(row.ticker.toUpperCase());
      if (!security) {
        return { ...row, status: 'unknown_ticker' as const };
      }
      try {
        const ratio = parseUnitPriceDecimal(row.price, security.quoteCurrency);
        return {
          ...row,
          status: 'ready' as const,
          securityId: security.id,
          numerator: ratio.numerator,
          denominator: ratio.denominator,
        };
      } catch {
        return { ...row, status: 'invalid_price' as const };
      }
    });
    return c.json({ rows: preview });
  });

  app.post('/api/investments/prices/commit', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = csvSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Price CSV is invalid', 400);
    }
    const previewResponse = await app.request(
      '/api/investments/prices/preview',
      {
        method: 'POST',
        headers: c.req.raw.headers,
        body: JSON.stringify(parsed.data),
      },
    );
    const preview = (await previewResponse.json()) as {
      rows: Array<{
        ticker: string;
        effectiveOn: string;
        status: string;
        securityId?: string;
        numerator?: number;
        denominator?: number;
      }>;
    };
    const userId = result.session.user.id;
    let inserted = 0;
    let skipped = 0;
    const unknown: string[] = [];
    for (const row of preview.rows) {
      if (row.status === 'unknown_ticker') {
        unknown.push(row.ticker);
        continue;
      }
      if (
        row.status !== 'ready' ||
        !row.securityId ||
        !row.numerator ||
        !row.denominator
      ) {
        continue;
      }
      const duplicate = await database.query(
        `SELECT id FROM "security_price"
         WHERE "workspaceId" = $1 AND "securityId" = $2 AND "effectiveOn" = $3 AND source = 'csv_import'`,
        [workspaceId, row.securityId, row.effectiveOn],
      );
      if (duplicate.rows[0]) {
        skipped += 1;
        continue;
      }
      const security = await database.query<{ quoteCurrency: string }>(
        'SELECT "quoteCurrency" FROM "security" WHERE id = $1 AND "workspaceId" = $2',
        [row.securityId, workspaceId],
      );
      await database.query(
        `INSERT INTO "security_price"
          (id, "userId", "workspaceId", "securityId", "effectiveOn", numerator, denominator, currency, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'csv_import')`,
        [
          crypto.randomUUID(),
          userId,
          workspaceId,
          row.securityId,
          row.effectiveOn,
          row.numerator,
          row.denominator,
          security.rows[0]?.quoteCurrency ?? 'LKR',
        ],
      );
      inserted += 1;
    }
    await audit(
      database,
      userId,
      'investments.price.import',
      'price',
      userId,
      workspaceId,
    );
    return c.json({ inserted, skipped, unknownTickers: unknown });
  });

  app.post('/api/investments/trades', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = tradeSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Trade details are invalid', 400);
    }
    const userId = result.session.user.id;
    const portfolio = await database.query<{
      id: string;
      quoteCurrency: string;
      settlementAccountId: string;
      investmentAccountId: string;
    }>(
      `SELECT id, "quoteCurrency", "settlementAccountId", "investmentAccountId"
       FROM "investment_portfolio" WHERE id = $1 AND "workspaceId" = $2`,
      [parsed.data.portfolioId, workspaceId],
    );
    const book = portfolio.rows[0];
    if (!book) {
      return jsonError('not_found', 'Portfolio not found', 404);
    }
    const settlement = await database.query<{
      ledgerAccountId: string;
      currency: string;
    }>(
      `SELECT "ledgerAccountId", currency FROM "financial_account"
       WHERE id = $1 AND "workspaceId" = $2`,
      [book.settlementAccountId, workspaceId],
    );
    const cash = settlement.rows[0];
    if (!cash) {
      return jsonError('invalid', 'Settlement account is missing', 400);
    }

    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const accounts = await ensureInvestmentAccounts(
        client,
        userId,
        workspaceId,
      );
      const tradeId = crypto.randomUUID();
      let journalId: string | null = null;
      let quantityScale = 0;
      const cashAmountMinor = parsed.data.cashAmountMinor ?? 0;
      const snapshot = await postingSnapshot(
        database,
        userId,
        book.quoteCurrency,
        parsed.data.tradeOn,
        cashAmountMinor,
      );

      if (parsed.data.kind === 'fee') {
        if (!cashAmountMinor) {
          throw new Error('Fee amount is required');
        }
        const journal = buildInvestmentFeeJournal({
          date: parsed.data.tradeOn,
          memo: 'Investment fee',
          settlementAccountId: cash.ledgerAccountId,
          expenseAccountId: accounts.investment_fee_expense,
          amountMinor: cashAmountMinor,
          currency: book.quoteCurrency,
        });
        const posted = await persistPostedJournal(client, {
          userId,
          workspaceId,
          journal,
          source: 'investment_fee',
          transactions: [
            {
              financialAccountId: book.settlementAccountId,
              payee: '',
              notes: '',
              originalAmountMinor: cashAmountMinor,
              originalCurrency: book.quoteCurrency,
              categoryId: null,
              transferId: null,
            },
          ],
          ...(snapshot ? { snapshot } : {}),
        });
        journalId = posted.journalId;
      } else {
        if (!parsed.data.securityId) {
          throw new Error('Security is required');
        }
        const security = await client.query<{
          id: string;
          quoteCurrency: string;
        }>(
          'SELECT id, "quoteCurrency" FROM "security" WHERE id = $1 AND "workspaceId" = $2',
          [parsed.data.securityId, workspaceId],
        );
        if (!security.rows[0]) {
          throw new Error('Security not found');
        }
        if (security.rows[0].quoteCurrency !== book.quoteCurrency) {
          throw new Error('Security currency must match the portfolio');
        }

        if (parsed.data.kind === 'split') {
          if (!parsed.data.splitNumerator || !parsed.data.splitDenominator) {
            throw new Error('Split ratio is required');
          }
          const lots = await loadLots(
            client,
            workspaceId,
            book.id,
            parsed.data.securityId,
          );
          const split = applySplit(
            lots,
            parsed.data.splitNumerator,
            parsed.data.splitDenominator,
          );
          await persistLots(client, workspaceId, split, []);
        } else {
          if (!parsed.data.quantity && parsed.data.kind !== 'dividend') {
            throw new Error('Quantity is required');
          }
          if (parsed.data.kind !== 'dividend') {
            quantityScale = parseQuantityDecimal(parsed.data.quantity!);
          }
          if (
            (parsed.data.kind === 'buy' ||
              parsed.data.kind === 'sell' ||
              parsed.data.kind === 'dividend') &&
            !cashAmountMinor
          ) {
            throw new Error('Cash amount is required');
          }

          if (parsed.data.kind === 'buy') {
            const journal = buildInvestmentBuyJournal({
              date: parsed.data.tradeOn,
              memo: 'Investment buy',
              settlementAccountId: cash.ledgerAccountId,
              investmentAccountId: book.investmentAccountId,
              amountMinor: cashAmountMinor,
              currency: book.quoteCurrency,
            });
            const posted = await persistPostedJournal(client, {
              userId,
              workspaceId,
              journal,
              source: 'investment_buy',
              transactions: [
                {
                  financialAccountId: book.settlementAccountId,
                  payee: '',
                  notes: '',
                  originalAmountMinor: cashAmountMinor,
                  originalCurrency: book.quoteCurrency,
                  categoryId: null,
                  transferId: null,
                },
              ],
              ...(snapshot ? { snapshot } : {}),
            });
            journalId = posted.journalId;
            await client.query(
              `INSERT INTO "investment_transaction"
                (id, "userId", "workspaceId", "portfolioId", "securityId", kind, "tradeOn",
                 "quantityScale", "cashAmountMinor", currency, "journalId")
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
              [
                tradeId,
                userId,
                workspaceId,
                book.id,
                parsed.data.securityId,
                'buy',
                parsed.data.tradeOn,
                quantityScale,
                cashAmountMinor,
                book.quoteCurrency,
                journalId,
              ],
            );
            await client.query(
              `INSERT INTO "holding_lot"
                (id, "userId", "workspaceId", "portfolioId", "securityId", "openedByTransactionId",
                 "originalQuantityScale", "remainingQuantityScale", "remainingCostMinor",
                 currency, "openedOn")
               VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10)`,
              [
                crypto.randomUUID(),
                userId,
                workspaceId,
                book.id,
                parsed.data.securityId,
                tradeId,
                quantityScale,
                cashAmountMinor,
                book.quoteCurrency,
                parsed.data.tradeOn,
              ],
            );
          } else if (parsed.data.kind === 'sell') {
            const lots = await loadLots(
              client,
              workspaceId,
              book.id,
              parsed.data.securityId,
            );
            const consumed = consumeFifoLots(lots, quantityScale);
            const consumedIds = lots
              .filter(
                (lot) => !consumed.lots.some((next) => next.id === lot.id),
              )
              .map((lot) => lot.id);
            const journal = buildInvestmentSellJournal({
              date: parsed.data.tradeOn,
              memo: 'Investment sell',
              settlementAccountId: cash.ledgerAccountId,
              investmentAccountId: book.investmentAccountId,
              gainAccountId: accounts.investment_realised_gain,
              lossAccountId: accounts.investment_realised_loss,
              proceedsMinor: cashAmountMinor,
              consumedCostMinor: consumed.consumedCostMinor,
              currency: book.quoteCurrency,
            });
            const posted = await persistPostedJournal(client, {
              userId,
              workspaceId,
              journal,
              source: 'investment_sell',
              transactions: [
                {
                  financialAccountId: book.settlementAccountId,
                  payee: '',
                  notes: '',
                  originalAmountMinor: cashAmountMinor,
                  originalCurrency: book.quoteCurrency,
                  categoryId: null,
                  transferId: null,
                },
              ],
              ...(snapshot ? { snapshot } : {}),
            });
            journalId = posted.journalId;
            await persistLots(client, workspaceId, consumed.lots, consumedIds);
          } else if (parsed.data.kind === 'dividend') {
            const journal = buildInvestmentDividendJournal({
              date: parsed.data.tradeOn,
              memo: 'Investment dividend',
              settlementAccountId: cash.ledgerAccountId,
              incomeAccountId: accounts.investment_dividend_income,
              amountMinor: cashAmountMinor,
              currency: book.quoteCurrency,
            });
            const posted = await persistPostedJournal(client, {
              userId,
              workspaceId,
              journal,
              source: 'investment_dividend',
              transactions: [
                {
                  financialAccountId: book.settlementAccountId,
                  payee: '',
                  notes: '',
                  originalAmountMinor: cashAmountMinor,
                  originalCurrency: book.quoteCurrency,
                  categoryId: null,
                  transferId: null,
                },
              ],
              ...(snapshot ? { snapshot } : {}),
            });
            journalId = posted.journalId;
          }
        }
      }

      if (parsed.data.kind !== 'buy') {
        await client.query(
          `INSERT INTO "investment_transaction"
            (id, "userId", "workspaceId", "portfolioId", "securityId", kind, "tradeOn",
             "quantityScale", "cashAmountMinor", currency, "splitNumerator",
             "splitDenominator", "journalId")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            tradeId,
            userId,
            workspaceId,
            book.id,
            parsed.data.securityId ?? null,
            parsed.data.kind,
            parsed.data.tradeOn,
            quantityScale,
            cashAmountMinor,
            book.quoteCurrency,
            parsed.data.splitNumerator ?? null,
            parsed.data.splitDenominator ?? null,
            journalId,
          ],
        );
      }

      await audit(
        client,
        userId,
        `investments.${parsed.data.kind}`,
        'investment_transaction',
        tradeId,
        workspaceId,
      );
      await client.query('COMMIT');
      return c.json({ id: tradeId, journalId, kind: parsed.data.kind });
    } catch (error) {
      await client.query('ROLLBACK');
      rethrowDatabaseError(error);
      const message =
        error instanceof Error ? error.message : 'Trade could not be posted';
      const status = message.includes('not found') ? 404 : 400;
      return jsonError('invalid', message, status);
    } finally {
      client.release();
    }
  });

  app.get('/api/investments/holdings', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const portfolioId = c.req.query('portfolioId');
    if (!portfolioId) {
      return jsonError('invalid', 'Portfolio is required', 400);
    }
    const loaded = await loadOwnerHoldings(
      database,
      result.session.user.id,
      portfolioId,
      c.req.query('asOf'),
      workspaceId,
    );
    if (!loaded) {
      return jsonError('not_found', 'Portfolio not found', 404);
    }
    return c.json(loaded);
  });

  app.get('/api/investments/returns', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const portfolioId = c.req.query('portfolioId');
    if (!portfolioId) {
      return jsonError('invalid', 'Portfolio is required', 400);
    }
    const loaded = await loadOwnerReturns(
      database,
      result.session.user.id,
      portfolioId,
      workspaceId,
    );
    if (!loaded) {
      return jsonError('not_found', 'Portfolio not found', 404);
    }
    return c.json(loaded);
  });

  app.get('/api/investments/benchmarks', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const exported = await loadOwnerInvestmentsExport(
      database,
      result.session.user.id,
      workspaceId,
    );
    return c.json({
      benchmarks: exported.benchmarkSeries.map((series) => ({
        ...series,
        comparison: compareBenchmark(
          series.points.map((point) => ({
            on: point.effectiveOn,
            value: point.value,
          })),
        ),
      })),
    });
  });

  app.post('/api/investments/benchmarks', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('unavailable', 'Persistence is unavailable', 503);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const parsed = benchmarkCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Benchmark details are invalid', 400);
    }
    const userId = result.session.user.id;
    const id = crypto.randomUUID();
    await database.query(
      'INSERT INTO "benchmark_series" (id, "userId", "workspaceId", name) VALUES ($1, $2, $3, $4)',
      [id, userId, workspaceId, parsed.data.name],
    );
    for (const point of parsed.data.points) {
      await database.query(
        `INSERT INTO "benchmark_point" (id, "userId", "workspaceId", "seriesId", "effectiveOn", value)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          userId,
          workspaceId,
          id,
          point.effectiveOn,
          point.value,
        ],
      );
    }
    await audit(
      database,
      userId,
      'investments.benchmark.create',
      'benchmark',
      id,
      workspaceId,
    );
    return c.json({
      id,
      name: parsed.data.name,
      comparison: compareBenchmark(
        parsed.data.points.map((point) => ({
          on: point.effectiveOn,
          value: point.value,
        })),
      ),
    });
  });
}
