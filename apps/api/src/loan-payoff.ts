import {
  isCurrencyCode,
  monthlyPayoffInterestMinor,
  occurrenceStatus,
  parsePlanningDate,
  planPayoff,
  type PayoffDebt,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { asDateOnly } from './fx.js';
import { jsonError } from './errors.js';
import { requireWorkspaceAccess } from './workspace-access.js';

const cardTermSchema = z.object({
  rateNumerator: z.number().int().nonnegative(),
  rateDenominator: z.number().int().positive(),
  minimumPaymentMinor: z.number().int().positive(),
  nextDueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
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

async function cardBalances(database: Pool, workspaceId: string) {
  const rows = await database.query<{
    id: string;
    name: string;
    currency: string;
    balanceMinor: string | number;
  }>(
    `SELECT
        fa.id,
        fa.name,
        fa.currency,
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
      WHERE fa."workspaceId" = $1
        AND fa.archived = false
        AND fa.kind = 'credit_card'
      GROUP BY fa.id, fa.name, fa.currency
      ORDER BY fa.name, fa.id`,
    [workspaceId],
  );
  return rows.rows.map((row) => ({
    id: row.id,
    name: row.name,
    currency: row.currency,
    balanceMinor: asSafeInteger(row.balanceMinor),
  }));
}

export async function loadPayoffDebts(
  database: Pool,
  workspaceId: string,
): Promise<PayoffDebt[]> {
  const loans = await database.query<{
    id: string;
    name: string;
    remainingPrincipalMinor: string | number;
    rateNumerator: string | number;
    rateDenominator: string | number;
    paymentMinor: string | number;
    currency: string;
  }>(
    `SELECT id, name, "remainingPrincipalMinor", "rateNumerator",
            "rateDenominator", "paymentMinor", currency
     FROM "loan"
     WHERE "workspaceId" = $1 AND archived = false
     ORDER BY name, id`,
    [workspaceId],
  );
  const debts: PayoffDebt[] = [];
  for (const loan of loans.rows) {
    const remainingPrincipalMinor = asSafeInteger(loan.remainingPrincipalMinor);
    if (remainingPrincipalMinor <= 0) {
      continue;
    }
    const payments = await database.query<{
      dueOn: Date | string;
      status: 'unpaid' | 'paid' | 'skipped';
      linkedTransactionId: string | null;
      reversed: boolean | null;
      journalStatus: string | null;
    }>(
      `SELECT p."dueOn", p.status, p."linkedTransactionId",
              t.reversed, j.status AS "journalStatus"
       FROM "loan_payment" p
       LEFT JOIN "ledger_transaction" t ON t.id = p."linkedTransactionId"
       LEFT JOIN "journal_entry" j ON j.id = t."journalId"
       WHERE p."loanId" = $1 AND p."workspaceId" = $2
       ORDER BY p."dueOn", p.id`,
      [loan.id, workspaceId],
    );
    const unpaid = payments.rows.find((payment) => {
      const status = occurrenceStatus({
        skipped: payment.status === 'skipped',
        linkedTransaction:
          payment.linkedTransactionId &&
          payment.journalStatus === 'posted' &&
          payment.reversed !== true
            ? { id: payment.linkedTransactionId, status: 'posted' }
            : payment.linkedTransactionId
              ? { id: payment.linkedTransactionId, status: 'reversed' }
              : null,
      });
      return status === 'unpaid';
    });
    if (!unpaid) {
      continue;
    }
    debts.push({
      id: loan.id,
      name: loan.name,
      remainingPrincipalMinor,
      rateNumerator: asSafeInteger(loan.rateNumerator),
      rateDenominator: asSafeInteger(loan.rateDenominator),
      paymentMinor: asSafeInteger(loan.paymentMinor),
      nextDueOn: asDateOnly(unpaid.dueOn),
      currency: loan.currency,
    });
  }

  const terms = await database.query<{
    financialAccountId: string;
    rateNumerator: string | number;
    rateDenominator: string | number;
    minimumPaymentMinor: string | number;
    currency: string;
    nextDueOn: Date | string;
  }>(
    `SELECT "financialAccountId", "rateNumerator", "rateDenominator",
            "minimumPaymentMinor", currency, "nextDueOn"
     FROM "card_payoff_term"
     WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const termsByAccount = new Map(
    terms.rows.map((row) => [row.financialAccountId, row]),
  );
  for (const card of await cardBalances(database, workspaceId)) {
    if (card.balanceMinor <= 0) {
      continue;
    }
    const term = termsByAccount.get(card.id);
    debts.push({
      id: card.id,
      name: card.name,
      remainingPrincipalMinor: card.balanceMinor,
      rateNumerator: term ? asSafeInteger(term.rateNumerator) : 0,
      rateDenominator: term ? asSafeInteger(term.rateDenominator) : 1,
      paymentMinor: term ? asSafeInteger(term.minimumPaymentMinor) : 1,
      nextDueOn: term ? asDateOnly(term.nextDueOn) : '1970-01-01',
      currency: card.currency,
      termsMissing: !term,
    });
  }
  return debts;
}

export function registerLoanPayoffRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, requireEnrolledSession } = options;

  app.get('/api/planning/payoff', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Payoff planning is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Payoff planning is unavailable', 404),
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const extraRaw = c.req.query('extraMinor');
    const extraMinor =
      extraRaw == null || extraRaw === '' ? 0 : Number(extraRaw);
    if (!Number.isSafeInteger(extraMinor) || extraMinor < 0) {
      return jsonError('invalid_request', 'Extra amount is invalid', 400);
    }
    const prefs = await ownerPrefs(database, result.session.user.id);
    const currency = c.req.query('currency') ?? prefs.currency;
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid_request', 'Payoff currency is invalid', 400);
    }
    const debts = await loadPayoffDebts(database, access.access.workspaceId);
    if (debts.some((debt) => debt.currency !== currency)) {
      return jsonError(
        'invalid_request',
        'Payoff run requires one currency',
        400,
      );
    }
    if (debts.some((debt) => debt.termsMissing)) {
      return jsonError('invalid_request', 'Card payoff terms are missing', 400);
    }
    try {
      const snowball = planPayoff({
        strategy: 'snowball',
        extraMinor,
        todayOn: prefs.todayOn,
        debts,
      });
      const avalanche = planPayoff({
        strategy: 'avalanche',
        extraMinor,
        todayOn: prefs.todayOn,
        debts,
      });
      return c.json({
        extraMinor,
        currency,
        debts: debts.map((debt) => ({
          id: debt.id,
          name: debt.name,
          remainingPrincipalMinor: debt.remainingPrincipalMinor,
          paymentMinor: debt.paymentMinor,
          nextDueOn: debt.nextDueOn,
          currency: debt.currency,
        })),
        snowball,
        avalanche,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Payoff plan is invalid';
      return jsonError('invalid_request', message, 400);
    }
  });

  app.put('/api/planning/payoff/cards/:accountId', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Payoff planning is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Payoff planning is unavailable', 404),
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const parsed = cardTermSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Card payoff terms are invalid', 400);
    }
    try {
      parsePlanningDate(parsed.data.nextDueOn);
    } catch {
      return jsonError('invalid_request', 'Card payoff terms are invalid', 400);
    }
    const accountId = c.req.param('accountId');
    const account = await database.query<{
      id: string;
      kind: string;
      currency: string;
      archived: boolean;
    }>(
      `SELECT id, kind, currency, archived
       FROM "financial_account"
       WHERE id = $1 AND "workspaceId" = $2`,
      [accountId, access.access.workspaceId],
    );
    const card = account.rows[0];
    if (!card) {
      return jsonError('not_found', 'Card is unavailable', 404);
    }
    if (card.kind !== 'credit_card' || card.archived) {
      return jsonError(
        'invalid_request',
        'Card payoff terms need a credit card',
        400,
      );
    }
    const balances = await cardBalances(database, access.access.workspaceId);
    const remainingPrincipalMinor =
      balances.find((row) => row.id === card.id)?.balanceMinor ?? 0;
    const interestMinor = monthlyPayoffInterestMinor(
      remainingPrincipalMinor,
      parsed.data.rateNumerator,
      parsed.data.rateDenominator,
    );
    if (
      remainingPrincipalMinor > 0 &&
      parsed.data.minimumPaymentMinor <= interestMinor
    ) {
      return jsonError(
        'invalid_request',
        'Card minimum payment must cover interest',
        400,
      );
    }
    const existing = await database.query<{ id: string }>(
      `SELECT id FROM "card_payoff_term"
       WHERE "workspaceId" = $1 AND "financialAccountId" = $2`,
      [access.access.workspaceId, card.id],
    );
    const termId = existing.rows[0]?.id ?? crypto.randomUUID();
    if (existing.rows[0]) {
      await database.query(
        `UPDATE "card_payoff_term"
         SET "rateNumerator" = $1, "rateDenominator" = $2,
             "minimumPaymentMinor" = $3, currency = $4, "nextDueOn" = $5
         WHERE id = $6 AND "workspaceId" = $7`,
        [
          parsed.data.rateNumerator,
          parsed.data.rateDenominator,
          parsed.data.minimumPaymentMinor,
          card.currency,
          parsed.data.nextDueOn,
          termId,
          access.access.workspaceId,
        ],
      );
    } else {
      await database.query(
        `INSERT INTO "card_payoff_term"
          (id, "userId", "workspaceId", "financialAccountId", "rateNumerator",
           "rateDenominator", "minimumPaymentMinor", currency, "nextDueOn")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          termId,
          result.session.user.id,
          access.access.workspaceId,
          card.id,
          parsed.data.rateNumerator,
          parsed.data.rateDenominator,
          parsed.data.minimumPaymentMinor,
          card.currency,
          parsed.data.nextDueOn,
        ],
      );
    }
    await database.query(
      `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        result.session.user.id,
        access.access.workspaceId,
        result.session.user.id,
        'planning.payoff.card_terms',
        'card_payoff_term',
        termId,
      ],
    );
    return c.json({
      financialAccountId: card.id,
      rateNumerator: parsed.data.rateNumerator,
      rateDenominator: parsed.data.rateDenominator,
      minimumPaymentMinor: parsed.data.minimumPaymentMinor,
      currency: card.currency,
      nextDueOn: parsed.data.nextDueOn,
    });
  });
}
