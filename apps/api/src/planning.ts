import {
  applyLoanPayment,
  classifyReminder,
  convertPlanningAmount,
  fullSafeToSpend,
  generateLoanSchedule,
  goalProgress,
  isCurrencyCode,
  linkOccurrence,
  occurrenceDatesUntil,
  occurrenceStatus,
  parsePlanningDate,
  projectCashFlow,
  safeToSpend,
  safeToSpendHorizon,
  skipOccurrence,
  envelopeAvailable,
  postedIncomeMinor,
  spentForCategory,
  uncategorisedSpentMinor,
  convertBudgetAmount,
  type BudgetActivityKind,
  type BudgetActivityLine,
  type BudgetFxSnapshot,
  type RecurrenceCadence,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';
import { asDateOnly } from './fx.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const billCreateSchema = z.object({
  name: z.string().trim().min(1),
  expectedAmountMinor: z.number().int().positive(),
  currency: z.string().optional(),
  cadence: z.enum(['weekly', 'monthly', 'yearly']),
  nextDueOn: dateSchema,
  categoryId: z.string().min(1).optional(),
  sourceAccountId: z.string().min(1).optional(),
  envelopeId: z.string().min(1).optional(),
});

const goalCreateSchema = z.object({
  name: z.string().trim().min(1),
  targetAmountMinor: z.number().int().positive(),
  currency: z.string().optional(),
  targetOn: dateSchema.optional(),
  plannedContributionMinor: z.number().int().nonnegative(),
  envelopeId: z.string().min(1).optional(),
});

const loanCreateSchema = z.object({
  name: z.string().trim().min(1),
  principalMinor: z.number().int().positive(),
  rateNumerator: z.number().int().nonnegative(),
  rateDenominator: z.number().int().positive(),
  paymentMinor: z.number().int().positive(),
  currency: z.string().optional(),
  nextDueOn: dateSchema,
  envelopeId: z.string().min(1).optional(),
});

const linkSchema = z.object({
  transactionId: z.string().min(1),
});

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

function addMonthsOn(dateOn: string, months: number): string {
  const year = Number(dateOn.slice(0, 4));
  const month = Number(dateOn.slice(5, 7));
  const day = Number(dateOn.slice(8, 10));
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

async function ownerPrefs(
  database: Pool,
  userId: string,
): Promise<{ currency: string; timeZone: string; todayOn: string }> {
  const preference = await database.query<{
    primaryCurrency: string;
    timeZone: string;
  }>('SELECT "primaryCurrency", "timeZone" FROM "user" WHERE id = $1', [
    userId,
  ]);
  const timeZone = preference.rows[0]?.timeZone ?? 'Asia/Colombo';
  return {
    currency: preference.rows[0]?.primaryCurrency ?? 'LKR',
    timeZone,
    todayOn: new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()),
  };
}

async function audit(
  database: Pool,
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

async function loadPostedTransaction(
  database: Pool,
  workspaceId: string,
  transactionId: string,
) {
  const row = await database.query<{
    id: string;
    reversed: boolean;
    originalAmountMinor: string | number;
    originalCurrency: string;
    status: string;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT t.id, t.reversed, t."originalAmountMinor", t."originalCurrency",
            j.status, j."fxBaseCurrency", j."fxQuoteCurrency", j."fxNumerator", j."fxDenominator"
     FROM "ledger_transaction" t
     JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t.id = $1 AND t."workspaceId" = $2`,
    [transactionId, workspaceId],
  );
  return row.rows[0] ?? null;
}

function snapshotFrom(row: {
  fxBaseCurrency: string | null;
  fxQuoteCurrency: string | null;
  fxNumerator: string | number | null;
  fxDenominator: string | number | null;
}): BudgetFxSnapshot | null {
  if (
    !row.fxBaseCurrency ||
    !row.fxQuoteCurrency ||
    row.fxNumerator == null ||
    row.fxDenominator == null
  ) {
    return null;
  }
  return {
    baseCurrency: row.fxBaseCurrency,
    quoteCurrency: row.fxQuoteCurrency,
    numerator: asSafeInteger(row.fxNumerator),
    denominator: asSafeInteger(row.fxDenominator),
  };
}

type UnconvertedAmount = {
  amountMinor: number;
  currency: string;
};

function signedPostingMinor(
  accountType: string,
  direction: string,
  amountMinor: number,
): number {
  if (accountType === 'liability') {
    return direction === 'credit' ? amountMinor : -amountMinor;
  }
  return direction === 'debit' ? amountMinor : -amountMinor;
}

async function listPlanningBalances(
  database: Pool,
  workspaceId: string,
  planningCurrency: string,
) {
  const accounts = await database.query<{
    id: string;
    kind: 'bank' | 'cash' | 'credit_card';
  }>(
    `SELECT id, kind FROM "financial_account"
     WHERE "workspaceId" = $1 AND archived = false
     ORDER BY id`,
    [workspaceId],
  );
  const postings = await database.query<{
    accountId: string;
    accountType: string;
    currency: string;
    direction: string;
    amountMinor: string | number;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT
        fa.id AS "accountId",
        la.type AS "accountType",
        fa.currency,
        posted.direction,
        posted."amountMinor",
        journal."fxBaseCurrency",
        journal."fxQuoteCurrency",
        journal."fxNumerator",
        journal."fxDenominator"
      FROM "financial_account" fa
      JOIN "ledger_account" la ON la.id = fa."ledgerAccountId"
      JOIN "posting" posted ON posted."ledgerAccountId" = la.id
      JOIN "journal_entry" journal
        ON journal.id = posted."journalId"
       AND journal.status = 'posted'
       AND journal."workspaceId" = fa."workspaceId"
      WHERE fa."workspaceId" = $1 AND fa.archived = false`,
    [workspaceId],
  );

  const balances = new Map<string, number>();
  const unconverted: UnconvertedAmount[] = [];
  for (const account of accounts.rows) {
    balances.set(account.id, 0);
  }
  for (const posting of postings.rows) {
    const signed = signedPostingMinor(
      posting.accountType,
      posting.direction,
      asSafeInteger(posting.amountMinor),
    );
    const converted = convertPlanningAmount({
      amountMinor: Math.abs(signed),
      currency: posting.currency,
      planningCurrency,
      snapshot: snapshotFrom(posting),
    });
    if (converted.status !== 'converted') {
      unconverted.push({
        amountMinor: converted.amountMinor,
        currency: converted.currency,
      });
      continue;
    }
    const current = balances.get(posting.accountId) ?? 0;
    balances.set(
      posting.accountId,
      current + (signed < 0 ? -converted.amountMinor : converted.amountMinor),
    );
  }

  return {
    accounts: accounts.rows.map((account) => ({
      accountId: account.id,
      kind: account.kind,
      balanceMinor: balances.get(account.id) ?? 0,
    })),
    unconverted,
  };
}

function convertCommitmentAmount(
  amountMinor: number,
  currency: string,
  planningCurrency: string,
  unconverted: UnconvertedAmount[],
): number {
  const converted = convertPlanningAmount({
    amountMinor,
    currency,
    planningCurrency,
    snapshot: null,
  });
  if (converted.status !== 'converted') {
    unconverted.push({
      amountMinor: converted.amountMinor,
      currency: converted.currency,
    });
    return 0;
  }
  return converted.amountMinor;
}

export async function createPlanningBill(
  database: Pool,
  input: {
    userId: string;
    workspaceId: string;
    name: string;
    expectedAmountMinor: number;
    currency: string;
    cadence: RecurrenceCadence;
    nextDueOn: string;
    categoryId?: string | null;
    sourceAccountId?: string | null;
    envelopeId?: string | null;
  },
) {
  const prefs = await ownerPrefs(database, input.userId);
  const id = crypto.randomUUID();
  await database.query(
    `INSERT INTO "recurring_bill"
      (id, "userId", name, "expectedAmountMinor", currency, cadence, "nextDueOn",
       "categoryId", "sourceAccountId", "envelopeId", "workspaceId")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      id,
      input.userId,
      input.name,
      input.expectedAmountMinor,
      input.currency,
      input.cadence,
      input.nextDueOn,
      input.categoryId ?? null,
      input.sourceAccountId ?? null,
      input.envelopeId ?? null,
      input.workspaceId,
    ],
  );
  const untilOn = addMonthsOn(prefs.todayOn, 12);
  const dates = occurrenceDatesUntil({
    nextDueOn: input.nextDueOn,
    cadence: input.cadence,
    untilOn: input.nextDueOn > untilOn ? input.nextDueOn : untilOn,
  });
  for (const dueOn of dates) {
    await database.query(
      `INSERT INTO "bill_occurrence"
        (id, "userId", "billId", "dueOn", "expectedAmountMinor", status, "workspaceId")
       VALUES ($1, $2, $3, $4, $5, 'unpaid', $6)`,
      [
        crypto.randomUUID(),
        input.userId,
        id,
        dueOn,
        input.expectedAmountMinor,
        input.workspaceId,
      ],
    );
  }
  await audit(
    database,
    input.userId,
    'planning.bill.create',
    'recurring_bill',
    id,
    input.workspaceId,
  );
  return loadBill(database, input.workspaceId, id);
}

async function loadBill(database: Pool, workspaceId: string, billId: string) {
  const bill = await database.query<{
    id: string;
    name: string;
    expectedAmountMinor: string | number;
    currency: string;
    cadence: RecurrenceCadence;
    nextDueOn: Date | string;
    categoryId: string | null;
    sourceAccountId: string | null;
    envelopeId: string | null;
  }>(
    `SELECT id, name, "expectedAmountMinor", currency, cadence, "nextDueOn",
            "categoryId", "sourceAccountId", "envelopeId"
     FROM "recurring_bill"
     WHERE id = $1 AND "workspaceId" = $2 AND archived = false`,
    [billId, workspaceId],
  );
  const row = bill.rows[0];
  if (!row) {
    return null;
  }
  const occurrences = await database.query<{
    id: string;
    dueOn: Date | string;
    expectedAmountMinor: string | number;
    status: 'unpaid' | 'paid' | 'skipped';
    linkedTransactionId: string | null;
    reversed: boolean | null;
    journalStatus: string | null;
  }>(
    `SELECT o.id, o."dueOn", o."expectedAmountMinor", o.status, o."linkedTransactionId",
            t.reversed, j.status AS "journalStatus"
     FROM "bill_occurrence" o
     LEFT JOIN "ledger_transaction" t ON t.id = o."linkedTransactionId"
     LEFT JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE o."billId" = $1 AND o."workspaceId" = $2
     ORDER BY o."dueOn"`,
    [billId, workspaceId],
  );
  return {
    id: row.id,
    name: row.name,
    expectedAmountMinor: asSafeInteger(row.expectedAmountMinor),
    currency: row.currency,
    cadence: row.cadence,
    nextDueOn: asDateOnly(row.nextDueOn),
    categoryId: row.categoryId,
    sourceAccountId: row.sourceAccountId,
    envelopeId: row.envelopeId,
    occurrences: occurrences.rows.map((occurrence) => {
      const linked =
        occurrence.linkedTransactionId &&
        occurrence.journalStatus === 'posted' &&
        occurrence.reversed !== true
          ? { id: occurrence.linkedTransactionId, status: 'posted' as const }
          : occurrence.linkedTransactionId
            ? {
                id: occurrence.linkedTransactionId,
                status: 'reversed' as const,
              }
            : null;
      return {
        id: occurrence.id,
        dueOn: asDateOnly(occurrence.dueOn),
        expectedAmountMinor: asSafeInteger(occurrence.expectedAmountMinor),
        status: occurrenceStatus({
          skipped: occurrence.status === 'skipped',
          linkedTransaction: linked,
        }),
        linkedTransactionId: occurrence.linkedTransactionId,
      };
    }),
  };
}

async function loadGoal(database: Pool, workspaceId: string, goalId: string) {
  const goal = await database.query<{
    id: string;
    name: string;
    targetAmountMinor: string | number;
    currency: string;
    targetOn: Date | string | null;
    plannedContributionMinor: string | number;
    envelopeId: string | null;
  }>(
    `SELECT id, name, "targetAmountMinor", currency, "targetOn",
            "plannedContributionMinor", "envelopeId"
     FROM "savings_goal"
     WHERE id = $1 AND "workspaceId" = $2 AND archived = false`,
    [goalId, workspaceId],
  );
  const row = goal.rows[0];
  if (!row) {
    return null;
  }
  const contributions = await database.query<{
    amountMinor: string | number;
    reversed: boolean | null;
    journalStatus: string | null;
  }>(
    `SELECT c."amountMinor", t.reversed, j.status AS "journalStatus"
     FROM "goal_contribution" c
     LEFT JOIN "ledger_transaction" t ON t.id = c."linkedTransactionId"
     LEFT JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE c."goalId" = $1 AND c."workspaceId" = $2`,
    [goalId, workspaceId],
  );
  const progress = goalProgress({
    targetMinor: asSafeInteger(row.targetAmountMinor),
    plannedContributionMinor: asSafeInteger(row.plannedContributionMinor),
    contributions: contributions.rows.map((contribution) => ({
      amountMinor: asSafeInteger(contribution.amountMinor),
      status:
        contribution.journalStatus === 'posted' &&
        contribution.reversed !== true
          ? 'posted'
          : 'reversed',
    })),
  });
  return {
    id: row.id,
    name: row.name,
    targetAmountMinor: asSafeInteger(row.targetAmountMinor),
    currency: row.currency,
    targetOn: row.targetOn ? asDateOnly(row.targetOn) : null,
    plannedContributionMinor: progress.plannedContributionMinor,
    envelopeId: row.envelopeId,
    progressMinor: progress.progressMinor,
    remainingMinor: progress.remainingMinor,
  };
}

async function loadLoan(database: Pool, workspaceId: string, loanId: string) {
  const loan = await database.query<{
    id: string;
    name: string;
    principalMinor: string | number;
    remainingPrincipalMinor: string | number;
    rateNumerator: string | number;
    rateDenominator: string | number;
    paymentMinor: string | number;
    currency: string;
    nextDueOn: Date | string;
    envelopeId: string | null;
  }>(
    `SELECT id, name, "principalMinor", "remainingPrincipalMinor", "rateNumerator",
            "rateDenominator", "paymentMinor", currency, "nextDueOn", "envelopeId"
     FROM "loan"
     WHERE id = $1 AND "workspaceId" = $2 AND archived = false`,
    [loanId, workspaceId],
  );
  const row = loan.rows[0];
  if (!row) {
    return null;
  }
  const payments = await database.query<{
    id: string;
    dueOn: Date | string;
    paymentMinor: string | number;
    principalPortionMinor: string | number;
    interestPortionMinor: string | number;
    status: 'unpaid' | 'paid' | 'skipped';
    linkedTransactionId: string | null;
    reversed: boolean | null;
    journalStatus: string | null;
  }>(
    `SELECT p.id, p."dueOn", p."paymentMinor", p."principalPortionMinor",
            p."interestPortionMinor", p.status, p."linkedTransactionId",
            t.reversed, j.status AS "journalStatus"
     FROM "loan_payment" p
     LEFT JOIN "ledger_transaction" t ON t.id = p."linkedTransactionId"
     LEFT JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE p."loanId" = $1 AND p."workspaceId" = $2
     ORDER BY p."dueOn"`,
    [loanId, workspaceId],
  );
  return {
    id: row.id,
    name: row.name,
    principalMinor: asSafeInteger(row.principalMinor),
    remainingPrincipalMinor: asSafeInteger(row.remainingPrincipalMinor),
    rateNumerator: asSafeInteger(row.rateNumerator),
    rateDenominator: asSafeInteger(row.rateDenominator),
    paymentMinor: asSafeInteger(row.paymentMinor),
    currency: row.currency,
    nextDueOn: asDateOnly(row.nextDueOn),
    envelopeId: row.envelopeId,
    schedule: payments.rows.map((payment) => ({
      id: payment.id,
      dueOn: asDateOnly(payment.dueOn),
      paymentMinor: asSafeInteger(payment.paymentMinor),
      principalMinor: asSafeInteger(payment.principalPortionMinor),
      interestMinor: asSafeInteger(payment.interestPortionMinor),
      status: occurrenceStatus({
        skipped: payment.status === 'skipped',
        linkedTransaction:
          payment.linkedTransactionId &&
          payment.journalStatus === 'posted' &&
          payment.reversed !== true
            ? { id: payment.linkedTransactionId, status: 'posted' }
            : payment.linkedTransactionId
              ? { id: payment.linkedTransactionId, status: 'reversed' }
              : null,
      }),
      linkedTransactionId: payment.linkedTransactionId,
    })),
  };
}

export async function loadOwnerPlanningExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const bills = await database.query(
    `SELECT id, name, "expectedAmountMinor", currency, cadence, "nextDueOn",
            "categoryId", "sourceAccountId", "envelopeId", archived, "createdAt"
     FROM "recurring_bill" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  const occurrences = await database.query(
    `SELECT id, "billId", "dueOn", "expectedAmountMinor", status, "linkedTransactionId"
     FROM "bill_occurrence" WHERE "workspaceId" = $1 ORDER BY "dueOn", id`,
    [workspaceId],
  );
  const goals = await database.query(
    `SELECT id, name, "targetAmountMinor", currency, "targetOn",
            "plannedContributionMinor", "envelopeId", archived, "createdAt"
     FROM "savings_goal" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  const contributions = await database.query(
    `SELECT id, "goalId", "linkedTransactionId", "amountMinor", currency, "createdAt"
     FROM "goal_contribution" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [workspaceId],
  );
  const loans = await database.query(
    `SELECT id, name, "principalMinor", "remainingPrincipalMinor", "rateNumerator",
            "rateDenominator", "paymentMinor", currency, "nextDueOn", "envelopeId",
            archived, "createdAt"
     FROM "loan" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  const payments = await database.query(
    `SELECT id, "loanId", "dueOn", "paymentMinor", "principalPortionMinor",
            "interestPortionMinor", status, "linkedTransactionId"
     FROM "loan_payment" WHERE "workspaceId" = $1 ORDER BY "dueOn", id`,
    [workspaceId],
  );
  const dismissals = await database.query(
    `SELECT id, "groupKey", "amountMinor", currency, cadence, "evidenceIds", "createdAt"
     FROM "recurrence_dismissal" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [workspaceId],
  );
  const cardTerms = await database.query(
    `SELECT id, "financialAccountId", "rateNumerator", "rateDenominator",
            "minimumPaymentMinor", currency, "nextDueOn", "createdAt"
     FROM "card_payoff_term" WHERE "workspaceId" = $1
     ORDER BY "financialAccountId", id`,
    [workspaceId],
  );
  return {
    recurringBills: bills.rows,
    billOccurrences: occurrences.rows,
    savingsGoals: goals.rows,
    goalContributions: contributions.rows,
    loans: loans.rows,
    loanPayments: payments.rows,
    recurrenceDismissals: dismissals.rows,
    cardPayoffTerms: cardTerms.rows,
  };
}

export async function loadOwnerCashFlow(
  database: Pool,
  userId: string,
  whatIf?: {
    whatIfAmountMinor: number | null;
    whatIfDueOn: string | null;
  },
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const prefs = await ownerPrefs(database, userId);
  const balances = await listPlanningBalances(
    database,
    workspaceId,
    prefs.currency,
  );
  const unconverted = [...balances.unconverted];
  const unpaid = await unpaidItems(
    database,
    userId,
    workspaceId,
    prefs.currency,
    unconverted,
  );
  const whatIfAmountMinor = whatIf?.whatIfAmountMinor ?? null;
  const whatIfDueOn = whatIf?.whatIfDueOn ?? null;
  const projection = projectCashFlow({
    todayOn: prefs.todayOn,
    months: 12,
    cashAndBank: balances.accounts
      .filter((account) => account.kind === 'cash' || account.kind === 'bank')
      .map((account) => ({
        accountId: account.accountId,
        kind: account.kind as 'cash' | 'bank',
        balanceMinor: account.balanceMinor,
      })),
    cards: balances.accounts
      .filter((account) => account.kind === 'credit_card')
      .map((account) => ({
        accountId: account.accountId,
        balanceMinor: account.balanceMinor,
      })),
    unpaidItems: unpaid,
    ...(whatIfAmountMinor && whatIfDueOn
      ? {
          whatIfItems: [
            ...unpaid,
            {
              dueOn: whatIfDueOn,
              amountMinor: whatIfAmountMinor,
              kind: 'bill' as const,
            },
          ],
        }
      : {}),
  });
  return { ...projection, unconverted };
}

export async function loadOwnerSafeToSpend(
  database: Pool,
  userId: string,
  workspaceId?: string,
): Promise<{ safeToSpendMinor: number; currency: string }> {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const prefs = await ownerPrefs(database, userId);
  const openPeriod = await database.query<{
    id: string;
    startOn: Date | string;
    endOn: Date | string;
    currency: string;
  }>(
    `SELECT id, "startOn", "endOn", currency
     FROM "budget_period" WHERE "workspaceId" = $1 AND status = 'open'
     ORDER BY "startOn" DESC LIMIT 1`,
    [workspaceId],
  );
  const horizon = safeToSpendHorizon({
    todayOn: prefs.todayOn,
    openPeriod: openPeriod.rows[0]
      ? {
          startOn: asDateOnly(openPeriod.rows[0].startOn),
          endOn: asDateOnly(openPeriod.rows[0].endOn),
        }
      : null,
  });
  const budget = openPeriod.rows[0]
    ? await budgetTerms(database, workspaceId, openPeriod.rows[0])
    : safeToSpend({
        postedIncomeMinor: 0,
        allocatedMinor: 0,
        rolloverMinor: 0,
        spentMinor: 0,
        envelopeAvailableMinor: [],
      });
  const unconverted: UnconvertedAmount[] = [];
  const unpaidBillsMinor = await sumUnpaidBills(
    database,
    workspaceId,
    horizon.startOn,
    horizon.endOn,
    prefs.currency,
    unconverted,
  );
  const loanPaymentsDueMinor = await sumLoanPayments(
    database,
    workspaceId,
    horizon.startOn,
    horizon.endOn,
    prefs.currency,
    unconverted,
  );
  const goalContributionsMinor = await sumGoalPlans(
    database,
    workspaceId,
    prefs.currency,
    unconverted,
  );
  const coveredByEnvelopeMinor = await coveredEnvelopeAmount(
    database,
    workspaceId,
    openPeriod.rows[0]?.id ?? null,
  );
  return {
    ...fullSafeToSpend({
      unallocatedMinor: budget.unallocatedMinor,
      reservedMinor: budget.reservedMinor,
      unpaidBillsMinor,
      loanPaymentsDueMinor,
      goalContributionsMinor,
      coveredByEnvelopeMinor,
    }),
    currency: prefs.currency,
  };
}

export function registerPlanningRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, requireEnrolledSession } = options;

  async function scoped(headers: Headers, userId: string, write = false) {
    return requireWorkspaceAccess(
      database,
      headers,
      userId,
      jsonError('not_found', 'Planning is unavailable', 404),
      write,
    );
  }

  app.get('/api/planning/bills', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning bills are unavailable', 404);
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
    const rows = await database.query<{ id: string }>(
      'SELECT id FROM "recurring_bill" WHERE "workspaceId" = $1 AND archived = false ORDER BY name',
      [workspaceId],
    );
    const bills = [];
    for (const row of rows.rows) {
      const bill = await loadBill(database, workspaceId, row.id);
      if (bill) {
        bills.push(bill);
      }
    }
    return c.json({ bills });
  });

  app.post('/api/planning/bills', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning bills are unavailable', 404);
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
    const parsed = billCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Bill is invalid', 400);
    }
    try {
      parsePlanningDate(parsed.data.nextDueOn);
    } catch {
      return jsonError('invalid_request', 'Bill is invalid', 400);
    }
    const userId = result.session.user.id;
    const prefs = await ownerPrefs(database, userId);
    const currency = parsed.data.currency ?? prefs.currency;
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid_request', 'Bill currency is invalid', 400);
    }
    const bill = await createPlanningBill(database, {
      userId,
      workspaceId,
      name: parsed.data.name,
      expectedAmountMinor: parsed.data.expectedAmountMinor,
      currency,
      cadence: parsed.data.cadence,
      nextDueOn: parsed.data.nextDueOn,
      categoryId: parsed.data.categoryId ?? null,
      sourceAccountId: parsed.data.sourceAccountId ?? null,
      envelopeId: parsed.data.envelopeId ?? null,
    });
    return c.json(bill);
  });

  app.post('/api/planning/occurrences/:id/skip', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning bills are unavailable', 404);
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
    const userId = result.session.user.id;
    const skipped = skipOccurrence();
    const updated = await database.query(
      `UPDATE "bill_occurrence" SET status = 'skipped', "linkedTransactionId" = NULL
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), workspaceId],
    );
    if (updated.rowCount === 0) {
      return jsonError('not_found', 'Occurrence not found', 404);
    }
    await audit(
      database,
      userId,
      'planning.occurrence.skip',
      'bill_occurrence',
      c.req.param('id'),
      workspaceId,
    );
    return c.json(skipped);
  });

  app.post('/api/planning/occurrences/:id/link', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning bills are unavailable', 404);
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
    const parsed = linkSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Occurrence link is invalid', 400);
    }
    const userId = result.session.user.id;
    const transaction = await loadPostedTransaction(
      database,
      workspaceId,
      parsed.data.transactionId,
    );
    if (
      !transaction ||
      transaction.status !== 'posted' ||
      transaction.reversed
    ) {
      return jsonError(
        'invalid_request',
        'Occurrence can link only to a posted transaction',
        400,
      );
    }
    const linked = linkOccurrence({
      skipped: false,
      linkedTransaction: { id: transaction.id, status: 'posted' },
    });
    const updated = await database.query(
      `UPDATE "bill_occurrence"
       SET status = 'paid', "linkedTransactionId" = $3
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), workspaceId, transaction.id],
    );
    if (updated.rowCount === 0) {
      return jsonError('not_found', 'Occurrence not found', 404);
    }
    await audit(
      database,
      userId,
      'planning.occurrence.link',
      'bill_occurrence',
      c.req.param('id'),
      workspaceId,
    );
    return c.json(linked);
  });

  app.get('/api/planning/goals', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning goals are unavailable', 404);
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
    const rows = await database.query<{ id: string }>(
      'SELECT id FROM "savings_goal" WHERE "workspaceId" = $1 AND archived = false ORDER BY name',
      [workspaceId],
    );
    const goals = [];
    for (const row of rows.rows) {
      const goal = await loadGoal(database, workspaceId, row.id);
      if (goal) {
        goals.push(goal);
      }
    }
    return c.json({ goals });
  });

  app.post('/api/planning/goals', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning goals are unavailable', 404);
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
    const parsed = goalCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Goal is invalid', 400);
    }
    const userId = result.session.user.id;
    const prefs = await ownerPrefs(database, userId);
    const currency = parsed.data.currency ?? prefs.currency;
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid_request', 'Goal currency is invalid', 400);
    }
    const id = crypto.randomUUID();
    await database.query(
      `INSERT INTO "savings_goal"
        (id, "userId", name, "targetAmountMinor", currency, "targetOn",
         "plannedContributionMinor", "envelopeId", "workspaceId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        userId,
        parsed.data.name,
        parsed.data.targetAmountMinor,
        currency,
        parsed.data.targetOn ?? null,
        parsed.data.plannedContributionMinor,
        parsed.data.envelopeId ?? null,
        workspaceId,
      ],
    );
    await audit(
      database,
      userId,
      'planning.goal.create',
      'savings_goal',
      id,
      workspaceId,
    );
    return c.json(await loadGoal(database, workspaceId, id));
  });

  app.post('/api/planning/goals/:id/contributions', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning goals are unavailable', 404);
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
    const parsed = linkSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Contribution is invalid', 400);
    }
    const userId = result.session.user.id;
    const goal = await loadGoal(database, workspaceId, c.req.param('id'));
    if (!goal) {
      return jsonError('not_found', 'Goal not found', 404);
    }
    const transaction = await loadPostedTransaction(
      database,
      workspaceId,
      parsed.data.transactionId,
    );
    if (
      !transaction ||
      transaction.status !== 'posted' ||
      transaction.reversed
    ) {
      return jsonError(
        'invalid_request',
        'Contribution can link only to a posted transaction',
        400,
      );
    }
    const converted = convertPlanningAmount({
      amountMinor: asSafeInteger(transaction.originalAmountMinor),
      currency: transaction.originalCurrency,
      planningCurrency: goal.currency,
      snapshot: snapshotFrom(transaction),
    });
    if (converted.status !== 'converted') {
      return jsonError(
        'invalid_request',
        'Contribution cannot convert without a stored FX snapshot',
        400,
      );
    }
    await database.query(
      `INSERT INTO "goal_contribution"
        (id, "userId", "goalId", "linkedTransactionId", "amountMinor", currency, "workspaceId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        userId,
        goal.id,
        transaction.id,
        converted.amountMinor,
        goal.currency,
        workspaceId,
      ],
    );
    await audit(
      database,
      userId,
      'planning.goal.link',
      'savings_goal',
      goal.id,
      workspaceId,
    );
    return c.json(await loadGoal(database, workspaceId, goal.id));
  });

  app.get('/api/planning/loans', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning loans are unavailable', 404);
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
    const rows = await database.query<{ id: string }>(
      'SELECT id FROM "loan" WHERE "workspaceId" = $1 AND archived = false ORDER BY name',
      [workspaceId],
    );
    const loans = [];
    for (const row of rows.rows) {
      const loan = await loadLoan(database, workspaceId, row.id);
      if (loan) {
        loans.push(loan);
      }
    }
    return c.json({ loans });
  });

  app.get('/api/planning/loans/:id', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning loans are unavailable', 404);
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
    const loan = await loadLoan(database, workspaceId, c.req.param('id'));
    if (!loan) {
      return jsonError('not_found', 'Loan not found', 404);
    }
    return c.json(loan);
  });

  app.post('/api/planning/loans', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning loans are unavailable', 404);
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
    const parsed = loanCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Loan is invalid', 400);
    }
    const userId = result.session.user.id;
    const prefs = await ownerPrefs(database, userId);
    const currency = parsed.data.currency ?? prefs.currency;
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid_request', 'Loan currency is invalid', 400);
    }
    let schedule;
    try {
      schedule = generateLoanSchedule({
        remainingPrincipalMinor: parsed.data.principalMinor,
        rateNumerator: parsed.data.rateNumerator,
        rateDenominator: parsed.data.rateDenominator,
        paymentMinor: parsed.data.paymentMinor,
        nextDueOn: parsed.data.nextDueOn,
      });
    } catch {
      return jsonError('invalid_request', 'Loan is invalid', 400);
    }
    const id = crypto.randomUUID();
    await database.query(
      `INSERT INTO "loan"
        (id, "userId", name, "principalMinor", "remainingPrincipalMinor",
         "rateNumerator", "rateDenominator", "paymentMinor", currency, "nextDueOn", "envelopeId", "workspaceId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        userId,
        parsed.data.name,
        parsed.data.principalMinor,
        parsed.data.principalMinor,
        parsed.data.rateNumerator,
        parsed.data.rateDenominator,
        parsed.data.paymentMinor,
        currency,
        parsed.data.nextDueOn,
        parsed.data.envelopeId ?? null,
        workspaceId,
      ],
    );
    for (const row of schedule) {
      await database.query(
        `INSERT INTO "loan_payment"
          (id, "userId", "loanId", "dueOn", "paymentMinor", "principalPortionMinor",
           "interestPortionMinor", status, "workspaceId")
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'unpaid', $8)`,
        [
          crypto.randomUUID(),
          userId,
          id,
          row.dueOn,
          row.paymentMinor,
          row.principalMinor,
          row.interestMinor,
          workspaceId,
        ],
      );
    }
    await audit(
      database,
      userId,
      'planning.loan.create',
      'loan',
      id,
      workspaceId,
    );
    return c.json(await loadLoan(database, workspaceId, id));
  });

  app.post('/api/planning/loan-payments/:id/link', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning loans are unavailable', 404);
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
    const parsed = linkSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Loan payment link is invalid', 400);
    }
    const userId = result.session.user.id;
    const payment = await database.query<{
      id: string;
      loanId: string;
      principalPortionMinor: string | number;
      status: string;
    }>(
      `SELECT id, "loanId", "principalPortionMinor", status
       FROM "loan_payment" WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), workspaceId],
    );
    const row = payment.rows[0];
    if (!row) {
      return jsonError('not_found', 'Loan payment not found', 404);
    }
    const transaction = await loadPostedTransaction(
      database,
      workspaceId,
      parsed.data.transactionId,
    );
    if (
      !transaction ||
      transaction.status !== 'posted' ||
      transaction.reversed
    ) {
      return jsonError(
        'invalid_request',
        'Loan payment can link only to a posted transaction',
        400,
      );
    }
    const loan = await loadLoan(database, workspaceId, row.loanId);
    if (!loan) {
      return jsonError('not_found', 'Loan not found', 404);
    }
    const applied = applyLoanPayment({
      remainingPrincipalMinor: loan.remainingPrincipalMinor,
      principalPortionMinor: asSafeInteger(row.principalPortionMinor),
      linkedTransaction: { id: transaction.id, status: 'posted' },
    });
    await database.query(
      `UPDATE "loan_payment"
       SET status = 'paid', "linkedTransactionId" = $3
       WHERE id = $1 AND "workspaceId" = $2`,
      [row.id, workspaceId, transaction.id],
    );
    await database.query(
      `UPDATE "loan" SET "remainingPrincipalMinor" = $3
       WHERE id = $1 AND "workspaceId" = $2`,
      [loan.id, workspaceId, applied.remainingPrincipalMinor],
    );
    await audit(
      database,
      userId,
      'planning.loan.link',
      'loan_payment',
      row.id,
      workspaceId,
    );
    return c.json({
      ...applied,
      remainingPrincipalMinor: applied.remainingPrincipalMinor,
    });
  });

  app.get('/api/planning/cash-flow', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Cash-flow is unavailable', 404);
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
    const userId = result.session.user.id;
    const whatIfAmount = c.req.query('whatIfAmountMinor');
    const whatIfDueOn = c.req.query('whatIfDueOn');
    const whatIfAmountMinor = whatIfAmount ? Number(whatIfAmount) : null;
    if (
      (whatIfAmount || whatIfDueOn) &&
      (whatIfAmountMinor == null ||
        !Number.isSafeInteger(whatIfAmountMinor) ||
        whatIfAmountMinor <= 0 ||
        !whatIfDueOn)
    ) {
      return jsonError('invalid_request', 'What-if override is invalid', 400);
    }
    if (whatIfDueOn) {
      try {
        parsePlanningDate(whatIfDueOn);
      } catch {
        return jsonError('invalid_request', 'What-if override is invalid', 400);
      }
    }
    return c.json(
      await loadOwnerCashFlow(
        database,
        userId,
        {
          whatIfAmountMinor,
          whatIfDueOn: whatIfDueOn ?? null,
        },
        workspaceId,
      ),
    );
  });

  app.get('/api/planning/reminders', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Planning reminders are unavailable', 404);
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
    const userId = result.session.user.id;
    const prefs = await ownerPrefs(database, userId);
    const bills = await database.query<{ id: string }>(
      'SELECT id FROM "recurring_bill" WHERE "workspaceId" = $1 AND archived = false',
      [workspaceId],
    );
    const reminders = [];
    for (const bill of bills.rows) {
      const loaded = await loadBill(database, workspaceId, bill.id);
      for (const occurrence of loaded?.occurrences ?? []) {
        const kind = classifyReminder({
          dueOn: occurrence.dueOn,
          status: occurrence.status,
          todayOn: prefs.todayOn,
        });
        if (kind) {
          reminders.push({
            kind,
            source: 'bill',
            occurrenceId: occurrence.id,
            dueOn: occurrence.dueOn,
          });
        }
      }
    }
    const loans = await database.query<{ id: string }>(
      'SELECT id FROM "loan" WHERE "workspaceId" = $1 AND archived = false',
      [workspaceId],
    );
    for (const loan of loans.rows) {
      const loaded = await loadLoan(database, workspaceId, loan.id);
      for (const payment of loaded?.schedule ?? []) {
        const kind = classifyReminder({
          dueOn: payment.dueOn,
          status: payment.status,
          todayOn: prefs.todayOn,
        });
        if (kind) {
          reminders.push({
            kind,
            source: 'loan',
            occurrenceId: payment.id,
            dueOn: payment.dueOn,
          });
        }
      }
    }
    const goals = await database.query<{
      id: string;
      targetOn: Date | string | null;
    }>(
      `SELECT id, "targetOn" FROM "savings_goal"
       WHERE "workspaceId" = $1 AND archived = false AND "targetOn" IS NOT NULL`,
      [workspaceId],
    );
    for (const goal of goals.rows) {
      const dueOn = asDateOnly(goal.targetOn!);
      const kind = classifyReminder({
        dueOn,
        status: 'unpaid',
        todayOn: prefs.todayOn,
      });
      if (kind) {
        reminders.push({
          kind,
          source: 'goal',
          occurrenceId: goal.id,
          dueOn,
        });
      }
    }
    return c.json({ reminders });
  });

  app.get('/api/planning/safe-to-spend', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Safe-to-spend is unavailable', 404);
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
    const userId = result.session.user.id;
    const prefs = await ownerPrefs(database, userId);
    const openPeriod = await database.query<{
      id: string;
      startOn: Date | string;
      endOn: Date | string;
      currency: string;
    }>(
      `SELECT id, "startOn", "endOn", currency
       FROM "budget_period" WHERE "workspaceId" = $1 AND status = 'open'
       ORDER BY "startOn" DESC LIMIT 1`,
      [workspaceId],
    );
    const horizon = safeToSpendHorizon({
      todayOn: prefs.todayOn,
      openPeriod: openPeriod.rows[0]
        ? {
            startOn: asDateOnly(openPeriod.rows[0].startOn),
            endOn: asDateOnly(openPeriod.rows[0].endOn),
          }
        : null,
    });
    const unconverted: UnconvertedAmount[] = [];
    const activity = await loadActivity(
      database,
      workspaceId,
      horizon.startOn,
      horizon.endOn,
      prefs.currency,
    );
    unconverted.push(...activity.unconverted);
    const figures = await loadOwnerSafeToSpend(database, userId, workspaceId);
    return c.json({
      ...figures,
      horizon,
      unconverted,
    });
  });
}

async function unpaidItems(
  database: Pool,
  userId: string,
  workspaceId: string,
  planningCurrency: string,
  unconverted: UnconvertedAmount[],
) {
  const bills = await database.query<{
    dueOn: Date | string;
    expectedAmountMinor: string | number;
    currency: string;
  }>(
    `SELECT o."dueOn", o."expectedAmountMinor", b.currency
     FROM "bill_occurrence" o
     JOIN "recurring_bill" b ON b.id = o."billId"
     LEFT JOIN "ledger_transaction" t ON t.id = o."linkedTransactionId"
     WHERE o."workspaceId" = $1 AND o.status <> 'skipped'
       AND (o.status = 'unpaid' OR t.reversed = true OR o."linkedTransactionId" IS NULL)`,
    [workspaceId],
  );
  const loans = await database.query<{
    dueOn: Date | string;
    paymentMinor: string | number;
    currency: string;
  }>(
    `SELECT p."dueOn", p."paymentMinor", l.currency
     FROM "loan_payment" p
     JOIN "loan" l ON l.id = p."loanId"
     LEFT JOIN "ledger_transaction" t ON t.id = p."linkedTransactionId"
     WHERE p."workspaceId" = $1 AND p.status <> 'skipped'
       AND (p.status = 'unpaid' OR t.reversed = true OR p."linkedTransactionId" IS NULL)`,
    [workspaceId],
  );
  const goals = await database.query<{
    plannedContributionMinor: string | number;
    currency: string;
  }>(
    `SELECT "plannedContributionMinor", currency FROM "savings_goal"
     WHERE "workspaceId" = $1 AND archived = false AND "plannedContributionMinor" > 0`,
    [workspaceId],
  );
  const prefs = await ownerPrefs(database, userId);
  const items = [];
  for (const row of bills.rows) {
    const amountMinor = convertCommitmentAmount(
      asSafeInteger(row.expectedAmountMinor),
      row.currency,
      planningCurrency,
      unconverted,
    );
    if (amountMinor > 0) {
      items.push({
        dueOn: asDateOnly(row.dueOn),
        amountMinor,
        kind: 'bill' as const,
      });
    }
  }
  for (const row of loans.rows) {
    const amountMinor = convertCommitmentAmount(
      asSafeInteger(row.paymentMinor),
      row.currency,
      planningCurrency,
      unconverted,
    );
    if (amountMinor > 0) {
      items.push({
        dueOn: asDateOnly(row.dueOn),
        amountMinor,
        kind: 'loan' as const,
      });
    }
  }
  for (const row of goals.rows) {
    const amountMinor = convertCommitmentAmount(
      asSafeInteger(row.plannedContributionMinor),
      row.currency,
      planningCurrency,
      unconverted,
    );
    if (amountMinor > 0) {
      items.push({
        dueOn: prefs.todayOn,
        amountMinor,
        kind: 'goal' as const,
      });
    }
  }
  return items;
}

async function sumUnpaidBills(
  database: Pool,
  workspaceId: string,
  startOn: string,
  endOn: string,
  planningCurrency: string,
  unconverted: UnconvertedAmount[],
) {
  const rows = await database.query<{
    expectedAmountMinor: string | number;
    currency: string;
  }>(
    `SELECT o."expectedAmountMinor", b.currency
     FROM "bill_occurrence" o
     JOIN "recurring_bill" b ON b.id = o."billId"
     LEFT JOIN "ledger_transaction" t ON t.id = o."linkedTransactionId"
     WHERE o."workspaceId" = $1
       AND o."dueOn" >= $2 AND o."dueOn" <= $3
       AND o.status <> 'skipped'
       AND (o.status = 'unpaid' OR t.reversed = true OR (o.status = 'paid' AND t.reversed = true))`,
    [workspaceId, startOn, endOn],
  );
  return rows.rows.reduce(
    (sum, row) =>
      sum +
      convertCommitmentAmount(
        asSafeInteger(row.expectedAmountMinor),
        row.currency,
        planningCurrency,
        unconverted,
      ),
    0,
  );
}

async function sumLoanPayments(
  database: Pool,
  workspaceId: string,
  startOn: string,
  endOn: string,
  planningCurrency: string,
  unconverted: UnconvertedAmount[],
) {
  const rows = await database.query<{
    paymentMinor: string | number;
    currency: string;
  }>(
    `SELECT p."paymentMinor", l.currency
     FROM "loan_payment" p
     JOIN "loan" l ON l.id = p."loanId"
     LEFT JOIN "ledger_transaction" t ON t.id = p."linkedTransactionId"
     WHERE p."workspaceId" = $1
       AND p."dueOn" >= $2 AND p."dueOn" <= $3
       AND p.status <> 'skipped'
       AND (p.status = 'unpaid' OR t.reversed = true)`,
    [workspaceId, startOn, endOn],
  );
  return rows.rows.reduce(
    (sum, row) =>
      sum +
      convertCommitmentAmount(
        asSafeInteger(row.paymentMinor),
        row.currency,
        planningCurrency,
        unconverted,
      ),
    0,
  );
}

async function sumGoalPlans(
  database: Pool,
  workspaceId: string,
  planningCurrency: string,
  unconverted: UnconvertedAmount[],
) {
  const rows = await database.query<{
    plannedContributionMinor: string | number;
    currency: string;
  }>(
    `SELECT "plannedContributionMinor", currency
     FROM "savings_goal" WHERE "workspaceId" = $1 AND archived = false`,
    [workspaceId],
  );
  return rows.rows.reduce(
    (sum, row) =>
      sum +
      convertCommitmentAmount(
        asSafeInteger(row.plannedContributionMinor),
        row.currency,
        planningCurrency,
        unconverted,
      ),
    0,
  );
}

async function coveredEnvelopeAmount(
  database: Pool,
  workspaceId: string,
  periodId: string | null,
) {
  if (!periodId) {
    return 0;
  }
  const rows = await database.query<{
    envelopeId: string;
    commitmentMinor: string | number;
  }>(
    `SELECT "envelopeId", SUM(amount)::bigint AS "commitmentMinor" FROM (
        SELECT b."envelopeId", o."expectedAmountMinor" AS amount
        FROM "recurring_bill" b
        JOIN "bill_occurrence" o ON o."billId" = b.id
        WHERE b."workspaceId" = $1 AND b."envelopeId" IS NOT NULL AND o.status = 'unpaid'
        UNION ALL
        SELECT g."envelopeId", g."plannedContributionMinor" AS amount
        FROM "savings_goal" g
        WHERE g."workspaceId" = $1 AND g."envelopeId" IS NOT NULL
        UNION ALL
        SELECT l."envelopeId", p."paymentMinor" AS amount
        FROM "loan" l
        JOIN "loan_payment" p ON p."loanId" = l.id
        WHERE l."workspaceId" = $1 AND l."envelopeId" IS NOT NULL AND p.status = 'unpaid'
      ) linked
      GROUP BY "envelopeId"`,
    [workspaceId],
  );
  let covered = 0;
  for (const row of rows.rows) {
    const available = await envelopeAvailableForPeriod(
      database,
      workspaceId,
      periodId,
      row.envelopeId,
    );
    covered += Math.min(
      Math.max(available, 0),
      asSafeInteger(row.commitmentMinor),
    );
  }
  return covered;
}

async function envelopeAvailableForPeriod(
  database: Pool,
  workspaceId: string,
  periodId: string,
  envelopeId: string,
) {
  const allocation = await database.query<{
    allocatedMinor: string | number;
    rolloverMinor: string | number;
    categoryId: string | null;
    startOn: Date | string;
    endOn: Date | string;
    currency: string;
  }>(
    `SELECT a."allocatedMinor", a."rolloverMinor", e."categoryId", p."startOn", p."endOn", p.currency
     FROM "budget_allocation" a
     JOIN "envelope" e ON e.id = a."envelopeId"
     JOIN "budget_period" p ON p.id = a."periodId"
     WHERE a."workspaceId" = $1 AND a."periodId" = $2 AND a."envelopeId" = $3`,
    [workspaceId, periodId, envelopeId],
  );
  const row = allocation.rows[0];
  if (!row) {
    return 0;
  }
  let spentMinor = 0;
  if (row.categoryId) {
    const activity = await loadActivity(
      database,
      workspaceId,
      asDateOnly(row.startOn),
      asDateOnly(row.endOn),
      row.currency,
    );
    spentMinor = spentForCategory(activity.lines, row.categoryId, {
      startOn: asDateOnly(row.startOn),
      endOn: asDateOnly(row.endOn),
    });
  }
  return envelopeAvailable({
    allocatedMinor: asSafeInteger(row.allocatedMinor),
    rolloverMinor: asSafeInteger(row.rolloverMinor),
    spentMinor,
  });
}

async function budgetTerms(
  database: Pool,
  workspaceId: string,
  period: {
    id: string;
    startOn: Date | string;
    endOn: Date | string;
    currency: string;
  },
) {
  const bounds = {
    startOn: asDateOnly(period.startOn),
    endOn: asDateOnly(period.endOn),
  };
  const activity = await loadActivity(
    database,
    workspaceId,
    bounds.startOn,
    bounds.endOn,
    period.currency,
  );
  const envelopes = await database.query<{
    id: string;
    categoryId: string | null;
    allocatedMinor: string | number | null;
    rolloverMinor: string | number | null;
  }>(
    `SELECT e.id, e."categoryId", a."allocatedMinor", a."rolloverMinor"
     FROM "envelope" e
     LEFT JOIN "budget_allocation" a
       ON a."envelopeId" = e.id AND a."periodId" = $2
     WHERE e."workspaceId" = $1 AND e.archived = false`,
    [workspaceId, period.id],
  );
  const envelopeAvailableMinor = envelopes.rows.map((envelope) => {
    const spentMinor = envelope.categoryId
      ? spentForCategory(activity.lines, envelope.categoryId, bounds)
      : 0;
    return envelopeAvailable({
      allocatedMinor: asSafeInteger(envelope.allocatedMinor ?? 0),
      rolloverMinor: asSafeInteger(envelope.rolloverMinor ?? 0),
      spentMinor,
    });
  });
  const allocatedMinor = envelopes.rows.reduce(
    (sum, envelope) => sum + asSafeInteger(envelope.allocatedMinor ?? 0),
    0,
  );
  const rolloverMinor = envelopes.rows.reduce(
    (sum, envelope) => sum + asSafeInteger(envelope.rolloverMinor ?? 0),
    0,
  );
  const spentMinor =
    envelopes.rows.reduce((sum, envelope) => {
      if (!envelope.categoryId) {
        return sum;
      }
      return (
        sum + spentForCategory(activity.lines, envelope.categoryId, bounds)
      );
    }, 0) + uncategorisedSpentMinor(activity.lines, bounds);
  return safeToSpend({
    postedIncomeMinor: postedIncomeMinor(activity.lines, bounds),
    allocatedMinor,
    rolloverMinor,
    spentMinor,
    envelopeAvailableMinor,
  });
}

async function loadActivity(
  database: Pool,
  workspaceId: string,
  startOn: string,
  endOn: string,
  currency = 'LKR',
) {
  const rows = await database.query<{
    source: string;
    date: Date | string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    categoryId: string | null;
    transferId: string | null;
    reversed: boolean;
    excludedFromBudget: boolean;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT j.source, j.date, t."originalAmountMinor", t."originalCurrency", t."categoryId",
            t."transferId", t.reversed, t."excludedFromBudget",
            j."fxBaseCurrency", j."fxQuoteCurrency", j."fxNumerator", j."fxDenominator"
     FROM "ledger_transaction" t
     JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t."workspaceId" = $1 AND j.date >= $2 AND j.date <= $3`,
    [workspaceId, startOn, endOn],
  );
  const lines: BudgetActivityLine[] = [];
  const unconverted: UnconvertedAmount[] = [];
  for (const row of rows.rows) {
    const converted = convertBudgetAmount({
      amountMinor: asSafeInteger(row.originalAmountMinor),
      currency: row.originalCurrency,
      budgetCurrency: currency,
      snapshot: snapshotFrom(row),
    });
    if (converted.status !== 'converted') {
      unconverted.push({
        amountMinor: converted.amountMinor,
        currency: converted.currency,
      });
      continue;
    }
    lines.push({
      kind: kindFromSource(row.source, row.transferId),
      postedOn: asDateOnly(row.date),
      amountMinor: converted.amountMinor,
      categoryId: row.categoryId,
      splits: [],
      reversed: row.reversed,
      excludedFromBudget: row.excludedFromBudget,
    });
  }
  return { lines, unconverted };
}

function kindFromSource(
  source: string,
  transferId: string | null,
): BudgetActivityKind {
  if (transferId || source === 'transfer') {
    return 'transfer';
  }
  if (
    source === 'income' ||
    source === 'expense' ||
    source === 'refund' ||
    source === 'card_payment' ||
    source === 'opening_balance'
  ) {
    return source;
  }
  return 'expense';
}
