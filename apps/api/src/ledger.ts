import {
  assertBalancedJournal,
  assertSplitTotal,
  buildCardPaymentJournal,
  buildCrossCurrencyTransferJournal,
  buildIncomeExpenseJournal,
  buildOpeningBalanceJournal,
  buildRefundJournal,
  buildTransferJournal,
  createConversionSnapshot,
  createMoney,
  createPostingLine,
  createRateRatio,
  getCurrency,
  reverseJournal,
  selectRate,
  type ConversionSnapshot,
  type JournalDraft,
} from '@monvra/domain';
import { overrideRatio, toDatedRate, type RateRow } from './fx.js';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { requireApiKeyActor } from './api-key-auth.js';
import {
  resolveWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

const SYSTEM_ACCOUNTS = [
  {
    key: 'opening_balance_equity',
    name: 'Opening-balance equity',
    type: 'equity',
  },
  { key: 'fx_clearing', name: 'FX clearing', type: 'asset' },
  {
    key: 'exchange_difference_income',
    name: 'Exchange-difference income',
    type: 'income',
  },
  {
    key: 'exchange_difference_expense',
    name: 'Exchange-difference expense',
    type: 'expense',
  },
  {
    key: 'uncategorised_income',
    name: 'Uncategorised income',
    type: 'income',
  },
  {
    key: 'uncategorised_expense',
    name: 'Uncategorised expense',
    type: 'expense',
  },
] as const;

const accountCreateSchema = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(['bank', 'cash', 'credit_card']),
  currency: z.string(),
});

const categoryCreateSchema = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(['income', 'expense']),
  parentId: z.string().min(1).optional(),
});

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const amountSchema = z.number().int().positive();

const transactionCreateSchema = z.discriminatedUnion('kind', [
  z.object({
    date: dateSchema,
    kind: z.enum(['income', 'expense', 'refund']),
    accountId: z.string().min(1),
    categoryId: z.string().min(1).optional(),
    amountMinor: amountSchema,
    currency: z.string(),
    payee: z.string().optional(),
    notes: z.string().optional(),
    memo: z.string().optional(),
    splits: z
      .array(
        z.object({
          categoryId: z.string().min(1),
          amountMinor: amountSchema,
        }),
      )
      .min(1)
      .optional(),
  }),
  z.object({
    date: dateSchema,
    kind: z.literal('transfer'),
    fromAccountId: z.string().min(1),
    toAccountId: z.string().min(1),
    amountMinor: amountSchema,
    toAmountMinor: amountSchema.optional(),
    currency: z.string(),
    overrideRate: z.string().optional(),
    payee: z.string().optional(),
    notes: z.string().optional(),
    memo: z.string().optional(),
  }),
  z.object({
    date: dateSchema,
    kind: z.literal('card_payment'),
    fromAccountId: z.string().min(1),
    cardAccountId: z.string().min(1),
    amountMinor: amountSchema,
    toAmountMinor: amountSchema.optional(),
    currency: z.string(),
    overrideRate: z.string().optional(),
    payee: z.string().optional(),
    notes: z.string().optional(),
    memo: z.string().optional(),
  }),
  z.object({
    date: dateSchema,
    kind: z.literal('opening_balance'),
    accountId: z.string().min(1),
    amountMinor: amountSchema,
    currency: z.string(),
    memo: z.string().optional(),
  }),
]);

const reverseSchema = z.object({
  date: dateSchema,
  memo: z.string().optional(),
});

const reconciliationStartSchema = z.object({
  accountId: z.string().min(1),
  statementDate: dateSchema,
  statementBalanceMinor: z.number().int(),
  statementCurrency: z.string(),
});

const reconciliationClearSchema = z.object({
  transactionIds: z.array(z.string().min(1)).min(1),
});

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

type AccountRow = {
  id: string;
  name: string;
  kind: 'bank' | 'cash' | 'credit_card';
  currency: string;
  ledgerAccountId: string;
  archived: boolean;
  balanceMinor: string | number;
};

type CategoryRow = {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  parentId: string | null;
  ledgerAccountId: string;
  archived: boolean;
};

type FinancialAccountRecord = {
  id: string;
  kind: 'bank' | 'cash' | 'credit_card';
  currency: string;
  ledgerAccountId: string;
};

export type Queryable = {
  query: Pool['query'];
};

export type TransactionInsert = {
  financialAccountId: string;
  payee: string;
  notes: string;
  originalAmountMinor: number;
  originalCurrency: string;
  categoryId: string | null;
  transferId: string | null;
  splits?: Array<{ categoryId: string; amountMinor: number; currency: string }>;
  importBatchId?: string | null;
  importFingerprint?: string | null;
  rawDescription?: string;
};

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

function serializeAccount(row: AccountRow) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    currency: row.currency,
    ledgerAccountId: row.ledgerAccountId,
    archived: row.archived,
    balanceMinor: asSafeInteger(row.balanceMinor),
  };
}

async function serializeTransactionsWithTags(
  database: Pool,
  workspaceId: string,
  rows: Array<{
    id: string;
    journalId: string;
    date: string;
    kind: string;
    accountId: string;
    accountName: string;
    categoryId: string | null;
    payee: string;
    notes: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    reversed: boolean;
    cleared: boolean;
    excludedFromBudget: boolean;
  }>,
) {
  const tags = await database.query<{ transactionId: string; tagId: string }>(
    `SELECT tt."transactionId", tt."tagId"
     FROM "transaction_tag" tt
     INNER JOIN "ledger_transaction" t ON t.id = tt."transactionId"
     WHERE t."workspaceId" = $1`,
    [workspaceId],
  );
  return rows.map((row) => ({
    id: row.id,
    journalId: row.journalId,
    date: row.date,
    kind: row.kind,
    accountId: row.accountId,
    accountName: row.accountName,
    categoryId: row.categoryId,
    payee: row.payee,
    notes: row.notes,
    originalAmountMinor: asSafeInteger(row.originalAmountMinor),
    originalCurrency: row.originalCurrency,
    reversed: row.reversed,
    cleared: row.cleared,
    excludedFromBudget: row.excludedFromBudget,
    tagIds: tags.rows
      .filter((tag) => tag.transactionId === row.id)
      .map((tag) => tag.tagId),
  }));
}

function serializeCategory(row: CategoryRow) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    parentId: row.parentId,
    ledgerAccountId: row.ledgerAccountId,
    archived: row.archived,
  };
}

export async function ensureSystemAccounts(
  database: Pool,
  userId: string,
  workspaceId?: string,
): Promise<void> {
  const scopedWorkspaceId = await workspaceIdForActor(
    database,
    userId,
    workspaceId,
  );
  const existing = await database.query<{ systemKey: string }>(
    'SELECT "systemKey" FROM "ledger_account" WHERE "workspaceId" = $1 AND system = true',
    [scopedWorkspaceId],
  );
  const present = new Set(existing.rows.map((row) => row.systemKey));

  for (const account of SYSTEM_ACCOUNTS) {
    if (present.has(account.key)) {
      continue;
    }
    await database.query(
      'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system, "systemKey") VALUES ($1, $2, $3, $4, $5, true, $6)',
      [
        crypto.randomUUID(),
        userId,
        scopedWorkspaceId,
        account.name,
        account.type,
        account.key,
      ],
    );
  }
}

async function listAccounts(database: Pool, workspaceId: string) {
  const result = await database.query<AccountRow>(
    `SELECT
        fa.id,
        fa.name,
        fa.kind,
        fa.currency,
        fa."ledgerAccountId",
        fa.archived,
        COALESCE(SUM(
          CASE
            WHEN posted.id IS NULL THEN 0
            WHEN la.type = 'liability' AND posted.direction = 'credit' THEN posted."amountMinor"
            WHEN la.type = 'liability' AND posted.direction = 'debit' THEN -posted."amountMinor"
            WHEN posted.direction = 'debit' THEN posted."amountMinor"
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
      GROUP BY fa.id, fa.name, fa.kind, fa.currency, fa."ledgerAccountId", fa.archived
      ORDER BY fa.name`,
    [workspaceId],
  );
  return result.rows.map(serializeAccount);
}

async function clearedAccountTotal(
  database: Pool,
  workspaceId: string,
  accountId: string,
  statementDate: string,
): Promise<number> {
  const result = await database.query<{ total: string | number }>(
    `SELECT COALESCE(SUM(
        CASE
          WHEN posted.id IS NULL THEN 0
          WHEN la.type = 'liability' AND posted.direction = 'credit' THEN posted."amountMinor"
          WHEN la.type = 'liability' AND posted.direction = 'debit' THEN -posted."amountMinor"
          WHEN posted.direction = 'debit' THEN posted."amountMinor"
          ELSE -posted."amountMinor"
        END
      ), 0) AS total
      FROM "financial_account" fa
      JOIN "ledger_account" la ON la.id = fa."ledgerAccountId"
      LEFT JOIN "ledger_transaction" t
        ON t."financialAccountId" = fa.id
        AND t."workspaceId" = fa."workspaceId"
        AND t.cleared = true
        AND t.reversed = false
      LEFT JOIN "journal_entry" journal
        ON journal.id = t."journalId"
        AND journal.status = 'posted'
        AND journal.date <= $3
      LEFT JOIN "posting" posted
        ON posted."journalId" = journal.id
        AND posted."ledgerAccountId" = la.id
      WHERE fa.id = $1 AND fa."workspaceId" = $2`,
    [accountId, workspaceId, statementDate],
  );
  return asSafeInteger(result.rows[0]?.total ?? 0);
}

async function loadFinancialAccount(
  database: Pool,
  workspaceId: string,
  accountId: string,
): Promise<FinancialAccountRecord | undefined> {
  const account = await database.query<FinancialAccountRecord>(
    'SELECT id, kind, currency, "ledgerAccountId" FROM "financial_account" WHERE id = $1 AND "workspaceId" = $2',
    [accountId, workspaceId],
  );
  return account.rows[0];
}

async function loadCategoryAccount(
  database: Pool,
  workspaceId: string,
  categoryId: string,
  kind: 'income' | 'expense',
): Promise<string | undefined> {
  const category = await database.query<{
    kind: string;
    ledgerAccountId: string;
  }>(
    'SELECT kind, "ledgerAccountId" FROM "category" WHERE id = $1 AND "workspaceId" = $2',
    [categoryId, workspaceId],
  );
  if (!category.rows[0] || category.rows[0].kind !== kind) {
    return undefined;
  }
  return category.rows[0].ledgerAccountId;
}

async function loadSystemAccountId(
  database: Pool,
  workspaceId: string,
  systemKey: string,
): Promise<string | undefined> {
  const system = await database.query<{ id: string }>(
    'SELECT id FROM "ledger_account" WHERE "workspaceId" = $1 AND "systemKey" = $2',
    [workspaceId, systemKey],
  );
  return system.rows[0]?.id;
}

export async function resolvePostingRate(
  database: Pool,
  userId: string,
  fromCurrency: string,
  toCurrency: string,
  date: string,
  overrideRate?: string,
): Promise<{
  rate: ReturnType<typeof createRateRatio>;
  source: 'manual' | 'user_override';
  effectiveOn: string;
} | null> {
  if (overrideRate) {
    return {
      rate: overrideRatio(fromCurrency, toCurrency, overrideRate),
      source: 'user_override',
      effectiveOn: date,
    };
  }
  const history = await database.query<RateRow>(
    'SELECT id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt" FROM "fx_rate" WHERE "userId" = $1',
    [userId],
  );
  const selected = selectRate(
    history.rows.map(toDatedRate),
    fromCurrency,
    toCurrency,
    date,
  );
  if (!selected) {
    return null;
  }
  return {
    rate: createRateRatio(
      selected.baseCurrency,
      selected.quoteCurrency,
      selected.numerator,
      selected.denominator,
    ),
    source: selected.source,
    effectiveOn: selected.effectiveOn,
  };
}

export async function persistPostedJournal(
  client: Queryable,
  input: {
    userId: string;
    workspaceId?: string;
    journal: JournalDraft;
    source: string;
    transactions: TransactionInsert[];
    snapshot?: ConversionSnapshot;
  },
): Promise<{ journalId: string; transactionIds: string[] }> {
  const workspaceId = await workspaceIdForActor(
    client,
    input.userId,
    input.workspaceId,
  );
  const journalId = crypto.randomUUID();
  await client.query(
    `INSERT INTO "journal_entry" (
        id, "userId", "workspaceId", date, status, source, memo,
        "fxBaseCurrency", "fxQuoteCurrency", "fxNumerator", "fxDenominator", "fxSource", "fxEffectiveOn"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      journalId,
      input.userId,
      workspaceId,
      input.journal.date,
      'posted',
      input.source,
      input.journal.memo,
      input.snapshot?.rate.baseCurrency ?? null,
      input.snapshot?.rate.quoteCurrency ?? null,
      input.snapshot?.rate.numerator ?? null,
      input.snapshot?.rate.denominator ?? null,
      input.snapshot?.source ?? null,
      input.snapshot?.effectiveOn ?? null,
    ],
  );
  for (const line of input.journal.lines) {
    await client.query(
      'INSERT INTO "posting" (id, "journalId", "ledgerAccountId", direction, "amountMinor", currency) VALUES ($1, $2, $3, $4, $5, $6)',
      [
        crypto.randomUUID(),
        journalId,
        line.accountId,
        line.direction,
        line.amount.amountMinor,
        line.amount.currency,
      ],
    );
  }

  const transactionIds: string[] = [];
  for (const transaction of input.transactions) {
    const transactionId = crypto.randomUUID();
    transactionIds.push(transactionId);
    await client.query(
      `INSERT INTO "ledger_transaction"
        (id, "userId", "workspaceId", "journalId", "financialAccountId", payee, notes,
         "originalAmountMinor", "originalCurrency", "categoryId", "transferId",
         "importBatchId", "importFingerprint", "rawDescription")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        transactionId,
        input.userId,
        workspaceId,
        journalId,
        transaction.financialAccountId,
        transaction.payee,
        transaction.notes,
        transaction.originalAmountMinor,
        transaction.originalCurrency,
        transaction.categoryId,
        transaction.transferId,
        transaction.importBatchId ?? null,
        transaction.importFingerprint ?? null,
        transaction.rawDescription ?? '',
      ],
    );
    for (const split of transaction.splits ?? []) {
      await client.query(
        'INSERT INTO "ledger_transaction_split" (id, "transactionId", "categoryId", "amountMinor", currency) VALUES ($1, $2, $3, $4, $5)',
        [
          crypto.randomUUID(),
          transactionId,
          split.categoryId,
          split.amountMinor,
          split.currency,
        ],
      );
    }
  }
  await writeAuditEvent(client, {
    userId: input.userId,
    workspaceId,
    action:
      input.source === 'reversal' ? 'transaction.reverse' : 'transaction.post',
    entityType: 'journal_entry',
    entityId: journalId,
  });
  return { journalId, transactionIds };
}

async function writeAuditEvent(
  client: Queryable,
  input: {
    userId: string;
    workspaceId?: string;
    action: string;
    entityType: string;
    entityId: string;
  },
): Promise<void> {
  const workspaceId = await workspaceIdForActor(
    client,
    input.userId,
    input.workspaceId,
  );
  await client.query(
    'INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [
      crypto.randomUUID(),
      input.userId,
      workspaceId,
      input.userId,
      input.action,
      input.entityType,
      input.entityId,
    ],
  );
}

export async function loadOwnerLedgerExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  const scopedWorkspaceId = await workspaceIdForActor(
    database,
    userId,
    workspaceId,
  );
  const ledgerAccounts = await database.query(
    `SELECT id, name, type, system, "systemKey", currency, archived, "createdAt"
     FROM "ledger_account" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [scopedWorkspaceId],
  );
  const financialAccounts = await database.query(
    `SELECT id, name, kind, currency, "ledgerAccountId", archived, "createdAt"
     FROM "financial_account" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [scopedWorkspaceId],
  );
  const categories = await database.query(
    `SELECT id, name, kind, "parentId", "ledgerAccountId", archived, "createdAt"
     FROM "category" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [scopedWorkspaceId],
  );
  const journals = await database.query<{
    id: string;
    date: string;
    status: string;
    source: string;
    memo: string;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
    fxSource: string | null;
    fxEffectiveOn: string | null;
    reversedByJournalId: string | null;
    createdAt: Date | string;
  }>(
    `SELECT id, date::text AS date, status, source, memo,
            "fxBaseCurrency", "fxQuoteCurrency", "fxNumerator", "fxDenominator",
            "fxSource", "fxEffectiveOn"::text AS "fxEffectiveOn",
            "reversedByJournalId", "createdAt"
     FROM "journal_entry" WHERE "workspaceId" = $1 ORDER BY date, "createdAt", id`,
    [scopedWorkspaceId],
  );
  const postings = await database.query<{
    id: string;
    journalId: string;
    ledgerAccountId: string;
    direction: string;
    amountMinor: string | number;
    currency: string;
  }>(
    `SELECT p.id, p."journalId", p."ledgerAccountId", p.direction, p."amountMinor", p.currency
     FROM posting p
     INNER JOIN "journal_entry" j ON j.id = p."journalId"
     WHERE j."workspaceId" = $1
     ORDER BY p.id`,
    [scopedWorkspaceId],
  );
  const transactions = await database.query<{
    id: string;
    journalId: string;
    financialAccountId: string;
    payee: string;
    notes: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    categoryId: string | null;
    transferId: string | null;
    cleared: boolean;
    excludedFromBudget: boolean;
    excludedFromReport: boolean;
    reversed: boolean;
    createdAt: Date | string;
  }>(
    `SELECT id, "journalId", "financialAccountId", payee, notes, "originalAmountMinor",
            "originalCurrency", "categoryId", "transferId", cleared,
            "excludedFromBudget", "excludedFromReport", reversed, "createdAt"
     FROM "ledger_transaction" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [scopedWorkspaceId],
  );
  const splits = await database.query<{
    id: string;
    transactionId: string;
    categoryId: string;
    amountMinor: string | number;
    currency: string;
  }>(
    `SELECT s.id, s."transactionId", s."categoryId", s."amountMinor", s.currency
     FROM "ledger_transaction_split" s
     INNER JOIN "ledger_transaction" t ON t.id = s."transactionId"
     WHERE t."workspaceId" = $1
     ORDER BY s.id`,
    [scopedWorkspaceId],
  );
  const reconciliationSessions = await database.query<{
    id: string;
    financialAccountId: string;
    statementDate: string;
    statementBalanceMinor: string | number;
    statementCurrency: string;
    status: string;
    createdAt: Date | string;
  }>(
    `SELECT id, "financialAccountId", "statementDate"::text AS "statementDate",
            "statementBalanceMinor", "statementCurrency", status, "createdAt"
     FROM "reconciliation_session" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [scopedWorkspaceId],
  );
  const auditEvents = await database.query(
    `SELECT id, actor, action, "entityType", "entityId", "createdAt"
     FROM "audit_event" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [scopedWorkspaceId],
  );

  return {
    ledgerAccounts: ledgerAccounts.rows,
    financialAccounts: financialAccounts.rows,
    categories: categories.rows,
    journals: journals.rows.map((row) => ({
      ...row,
      fxNumerator:
        row.fxNumerator === null ? null : asSafeInteger(row.fxNumerator),
      fxDenominator:
        row.fxDenominator === null ? null : asSafeInteger(row.fxDenominator),
    })),
    postings: postings.rows.map((row) => ({
      ...row,
      amountMinor: asSafeInteger(row.amountMinor),
    })),
    transactions: transactions.rows.map((row) => ({
      ...row,
      originalAmountMinor: asSafeInteger(row.originalAmountMinor),
    })),
    transactionSplits: splits.rows.map((row) => ({
      ...row,
      amountMinor: asSafeInteger(row.amountMinor),
    })),
    reconciliationSessions: reconciliationSessions.rows.map((row) => ({
      ...row,
      statementBalanceMinor: asSafeInteger(row.statementBalanceMinor),
    })),
    auditEvents: auditEvents.rows,
  };
}

export function registerLedgerRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
    prefix?: string;
    publicSurface?: boolean;
    onLedgerEvent?: (input: {
      userId: string;
      eventType: 'transaction.posted' | 'transaction.reversed';
      transactionId: string;
      workspaceId: string;
    }) => Promise<void>;
  },
): void {
  const {
    database,
    requireEnrolledSession,
    prefix = '/api/ledger',
    publicSurface = false,
    onLedgerEvent,
  } = options;

  async function scopedAccess(headers: Headers, userId: string, write = false) {
    if (publicSurface && write) {
      const keyCheck = await requireApiKeyActor(database, headers, true);
      if ('error' in keyCheck) {
        return keyCheck;
      }
    }
    return resolveWorkspaceAccess(database!, headers, userId, { write });
  }

  app.get(`${prefix}/accounts`, async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Ledger accounts are unavailable', 404);
    }
    const access = await scopedAccess(
      c.req.raw.headers,
      result.session.user.id,
    );
    if ('error' in access) {
      return access.error;
    }
    await ensureSystemAccounts(
      database,
      access.access.userId,
      access.access.workspaceId,
    );
    return c.json({
      accounts: await listAccounts(database, access.access.workspaceId),
    });
  });

  if (!publicSurface) {
    app.post(`${prefix}/accounts`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError('invalid_account', 'Account is invalid', 400);
      }
      const parsed = accountCreateSchema.safeParse(body);
      if (!parsed.success) {
        return jsonError('invalid_account', 'Account is invalid', 400);
      }
      try {
        getCurrency(parsed.data.currency);
      } catch {
        return jsonError('invalid_account', 'Account is invalid', 400);
      }
      if (!database) {
        return jsonError('not_found', 'Ledger accounts are unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }

      const userId = access.access.userId;
      const workspaceId = access.access.workspaceId;
      await ensureSystemAccounts(database, userId, workspaceId);
      const ledgerAccountId = crypto.randomUUID();
      const accountId = crypto.randomUUID();
      const ledgerType =
        parsed.data.kind === 'credit_card' ? 'liability' : 'asset';
      const client = await database.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system, currency) VALUES ($1, $2, $3, $4, $5, false, $6)',
          [
            ledgerAccountId,
            userId,
            workspaceId,
            parsed.data.name,
            ledgerType,
            parsed.data.currency,
          ],
        );
        await client.query(
          'INSERT INTO "financial_account" (id, "userId", "workspaceId", name, kind, currency, "ledgerAccountId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [
            accountId,
            userId,
            workspaceId,
            parsed.data.name,
            parsed.data.kind,
            parsed.data.currency,
            ledgerAccountId,
          ],
        );
        await writeAuditEvent(client, {
          userId,
          workspaceId,
          action: 'account.create',
          entityType: 'financial_account',
          entityId: accountId,
        });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return c.json({
        id: accountId,
        name: parsed.data.name,
        kind: parsed.data.kind,
        currency: parsed.data.currency,
        ledgerAccountId,
        archived: false,
        balanceMinor: 0,
      });
    });
  }

  app.get(`${prefix}/categories`, async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Ledger categories are unavailable', 404);
    }
    const access = await scopedAccess(
      c.req.raw.headers,
      result.session.user.id,
    );
    if ('error' in access) {
      return access.error;
    }
    await ensureSystemAccounts(
      database,
      access.access.userId,
      access.access.workspaceId,
    );
    const rows = await database.query<CategoryRow>(
      'SELECT id, name, kind, "parentId", "ledgerAccountId", archived FROM "category" WHERE "workspaceId" = $1 ORDER BY name',
      [access.access.workspaceId],
    );
    return c.json({ categories: rows.rows.map(serializeCategory) });
  });

  if (!publicSurface) {
    app.post(`${prefix}/categories`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError('invalid_category', 'Category is invalid', 400);
      }
      const parsed = categoryCreateSchema.safeParse(body);
      if (!parsed.success) {
        return jsonError('invalid_category', 'Category is invalid', 400);
      }
      if (!database) {
        return jsonError('not_found', 'Ledger categories are unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }

      const userId = access.access.userId;
      const workspaceId = access.access.workspaceId;
      await ensureSystemAccounts(database, userId, workspaceId);

      if (parsed.data.parentId) {
        const parent = await database.query<{ id: string; kind: string }>(
          'SELECT id, kind FROM "category" WHERE id = $1 AND "workspaceId" = $2',
          [parsed.data.parentId, workspaceId],
        );
        if (!parent.rows[0] || parent.rows[0].kind !== parsed.data.kind) {
          return jsonError('invalid_category', 'Category is invalid', 400);
        }
      }

      const ledgerAccountId = crypto.randomUUID();
      const categoryId = crypto.randomUUID();
      const client = await database.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system) VALUES ($1, $2, $3, $4, $5, false)',
          [
            ledgerAccountId,
            userId,
            workspaceId,
            parsed.data.name,
            parsed.data.kind,
          ],
        );
        await client.query(
          'INSERT INTO "category" (id, "userId", "workspaceId", name, kind, "parentId", "ledgerAccountId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [
            categoryId,
            userId,
            workspaceId,
            parsed.data.name,
            parsed.data.kind,
            parsed.data.parentId ?? null,
            ledgerAccountId,
          ],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return c.json({
        id: categoryId,
        name: parsed.data.name,
        kind: parsed.data.kind,
        parentId: parsed.data.parentId ?? null,
        ledgerAccountId,
        archived: false,
      });
    });
  }

  app.get(`${prefix}/transactions`, async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Ledger posting is unavailable', 404);
    }
    const access = await scopedAccess(
      c.req.raw.headers,
      result.session.user.id,
    );
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<{
      id: string;
      journalId: string;
      date: string;
      kind: string;
      accountId: string;
      accountName: string;
      categoryId: string | null;
      payee: string;
      notes: string;
      originalAmountMinor: string | number;
      originalCurrency: string;
      reversed: boolean;
      cleared: boolean;
      excludedFromBudget: boolean;
    }>(
      `SELECT
          t.id,
          t."journalId",
          j.date::text AS date,
          j.source AS kind,
          t."financialAccountId" AS "accountId",
          fa.name AS "accountName",
          t."categoryId",
          t.payee,
          t.notes,
          t."originalAmountMinor",
          t."originalCurrency",
          t.reversed,
          t.cleared,
          t."excludedFromBudget"
        FROM "ledger_transaction" t
        JOIN "journal_entry" j ON j.id = t."journalId"
        JOIN "financial_account" fa ON fa.id = t."financialAccountId"
        WHERE t."workspaceId" = $1
        ORDER BY j.date DESC, t."createdAt" DESC, t.id`,
      [access.access.workspaceId],
    );
    return c.json({
      transactions: await serializeTransactionsWithTags(
        database,
        access.access.workspaceId,
        rows.rows,
      ),
    });
  });

  if (!publicSurface) {
    app.patch(`${prefix}/transactions/:id/budget`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      if (!database) {
        return jsonError('not_found', 'Ledger posting is unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }
      const parsed = z
        .object({ excludedFromBudget: z.boolean() })
        .safeParse(await c.req.json());
      if (!parsed.success) {
        return jsonError('invalid_request', 'Budget exclusion is invalid', 400);
      }
      const updated = await database.query<{
        id: string;
        excludedFromBudget: boolean;
      }>(
        `UPDATE "ledger_transaction"
       SET "excludedFromBudget" = $1
       WHERE id = $2 AND "workspaceId" = $3
       RETURNING id, "excludedFromBudget"`,
        [
          parsed.data.excludedFromBudget,
          c.req.param('id'),
          access.access.workspaceId,
        ],
      );
      if (!updated.rows[0]) {
        return jsonError('not_found', 'Transaction not found', 404);
      }
      return c.json(updated.rows[0]);
    });
  }

  app.post(`${prefix}/transactions`, async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }
    const parsed = transactionCreateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Ledger posting is unavailable', 404);
    }
    const access = await scopedAccess(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }

    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    await ensureSystemAccounts(database, userId, workspaceId);
    const invalid = () =>
      jsonError('invalid_transaction', 'Transaction is invalid', 400);

    let journal: JournalDraft;
    let snapshot: ConversionSnapshot | undefined;
    let destinationAmountMinor: number | undefined;
    let destinationCurrency: string | undefined;
    let transactions: TransactionInsert[];
    let balanceAccountId: string;
    const responseKind = parsed.data.kind;
    let responseAccountId: string | null;
    let responseCategoryId: string | null = null;
    const payee = 'payee' in parsed.data ? (parsed.data.payee ?? '') : '';
    const notes = 'notes' in parsed.data ? (parsed.data.notes ?? '') : '';

    try {
      if (
        parsed.data.kind === 'income' ||
        parsed.data.kind === 'expense' ||
        parsed.data.kind === 'refund'
      ) {
        const financialAccount = await loadFinancialAccount(
          database,
          workspaceId,
          parsed.data.accountId,
        );
        if (
          !financialAccount ||
          financialAccount.currency !== parsed.data.currency
        ) {
          return invalid();
        }
        if (parsed.data.splits && parsed.data.categoryId) {
          return invalid();
        }

        const lines = [];
        if (parsed.data.splits) {
          assertSplitTotal(
            parsed.data.amountMinor,
            parsed.data.splits.map((split) =>
              createMoney(split.amountMinor, parsed.data.currency),
            ),
          );
          for (const split of parsed.data.splits) {
            const categoryAccountId = await loadCategoryAccount(
              database,
              workspaceId,
              split.categoryId,
              parsed.data.kind === 'refund' ? 'expense' : parsed.data.kind,
            );
            if (!categoryAccountId) {
              return invalid();
            }
            lines.push(
              createPostingLine(
                categoryAccountId,
                parsed.data.kind === 'expense' ? 'debit' : 'credit',
                split.amountMinor,
                parsed.data.currency,
              ),
            );
          }
          lines.push(
            createPostingLine(
              financialAccount.ledgerAccountId,
              parsed.data.kind === 'expense' ? 'credit' : 'debit',
              parsed.data.amountMinor,
              parsed.data.currency,
            ),
          );
          journal = {
            date: parsed.data.date,
            memo: parsed.data.memo ?? parsed.data.payee ?? '',
            lines,
          };
          assertBalancedJournal(journal);
        } else {
          let categoryAccountId: string | undefined;
          if (parsed.data.categoryId) {
            categoryAccountId = await loadCategoryAccount(
              database,
              workspaceId,
              parsed.data.categoryId,
              parsed.data.kind === 'income' ? 'income' : 'expense',
            );
          } else {
            categoryAccountId = await loadSystemAccountId(
              database,
              workspaceId,
              parsed.data.kind === 'income'
                ? 'uncategorised_income'
                : 'uncategorised_expense',
            );
          }
          if (!categoryAccountId) {
            return invalid();
          }
          journal =
            parsed.data.kind === 'refund'
              ? buildRefundJournal({
                  date: parsed.data.date,
                  memo: parsed.data.memo ?? parsed.data.payee ?? '',
                  accountId: financialAccount.ledgerAccountId,
                  categoryAccountId,
                  amountMinor: parsed.data.amountMinor,
                  currency: parsed.data.currency,
                })
              : buildIncomeExpenseJournal({
                  date: parsed.data.date,
                  memo: parsed.data.memo ?? parsed.data.payee ?? '',
                  kind: parsed.data.kind,
                  accountId: financialAccount.ledgerAccountId,
                  categoryAccountId,
                  amountMinor: parsed.data.amountMinor,
                  currency: parsed.data.currency,
                });
        }

        transactions = [
          {
            financialAccountId: financialAccount.id,
            payee,
            notes,
            originalAmountMinor: parsed.data.amountMinor,
            originalCurrency: parsed.data.currency,
            categoryId: parsed.data.categoryId ?? null,
            transferId: null,
            ...(parsed.data.splits
              ? {
                  splits: parsed.data.splits.map((split) => ({
                    categoryId: split.categoryId,
                    amountMinor: split.amountMinor,
                    currency: parsed.data.currency,
                  })),
                }
              : {}),
          },
        ];
        balanceAccountId = financialAccount.id;
        responseAccountId = financialAccount.id;
        responseCategoryId = parsed.data.categoryId ?? null;
        const preference = await database.query<{ primaryCurrency: string }>(
          'SELECT "primaryCurrency" FROM "user" WHERE id = $1',
          [userId],
        );
        const primaryCurrency =
          preference.rows[0]?.primaryCurrency ?? financialAccount.currency;
        if (financialAccount.currency !== primaryCurrency) {
          const resolved = await resolvePostingRate(
            database,
            userId,
            financialAccount.currency,
            primaryCurrency,
            parsed.data.date,
          );
          if (resolved) {
            snapshot = createConversionSnapshot({
              original: createMoney(
                parsed.data.amountMinor,
                financialAccount.currency,
              ),
              targetCurrency: primaryCurrency,
              rate: resolved.rate,
              source: resolved.source,
              effectiveOn: resolved.effectiveOn,
            });
          }
        }
      } else if (parsed.data.kind === 'transfer') {
        const fromAccount = await loadFinancialAccount(
          database,
          workspaceId,
          parsed.data.fromAccountId,
        );
        const toAccount = await loadFinancialAccount(
          database,
          workspaceId,
          parsed.data.toAccountId,
        );
        if (
          !fromAccount ||
          !toAccount ||
          fromAccount.id === toAccount.id ||
          fromAccount.currency !== parsed.data.currency
        ) {
          return invalid();
        }
        const transferId = crypto.randomUUID();
        if (fromAccount.currency === toAccount.currency) {
          journal = buildTransferJournal({
            date: parsed.data.date,
            memo: parsed.data.memo ?? parsed.data.payee ?? '',
            fromAccountId: fromAccount.ledgerAccountId,
            toAccountId: toAccount.ledgerAccountId,
            amountMinor: parsed.data.amountMinor,
            currency: parsed.data.currency,
          });
          transactions = [
            {
              financialAccountId: fromAccount.id,
              payee,
              notes,
              originalAmountMinor: parsed.data.amountMinor,
              originalCurrency: parsed.data.currency,
              categoryId: null,
              transferId,
            },
            {
              financialAccountId: toAccount.id,
              payee,
              notes,
              originalAmountMinor: parsed.data.amountMinor,
              originalCurrency: parsed.data.currency,
              categoryId: null,
              transferId,
            },
          ];
        } else {
          if (!parsed.data.toAmountMinor) {
            return invalid();
          }
          const resolved = await resolvePostingRate(
            database,
            userId,
            fromAccount.currency,
            toAccount.currency,
            parsed.data.date,
            parsed.data.overrideRate,
          );
          if (!resolved) {
            return jsonError('missing_rate', 'No usable exchange rate', 400);
          }
          const preference = await database.query<{ primaryCurrency: string }>(
            'SELECT "primaryCurrency" FROM "user" WHERE id = $1',
            [userId],
          );
          const clearingAccountId = await loadSystemAccountId(
            database,
            workspaceId,
            'fx_clearing',
          );
          const exchangeIncomeId = await loadSystemAccountId(
            database,
            workspaceId,
            'exchange_difference_income',
          );
          const exchangeExpenseId = await loadSystemAccountId(
            database,
            workspaceId,
            'exchange_difference_expense',
          );
          if (!clearingAccountId || !exchangeIncomeId || !exchangeExpenseId) {
            return invalid();
          }
          const postedFx = buildCrossCurrencyTransferJournal({
            date: parsed.data.date,
            memo: parsed.data.memo ?? parsed.data.payee ?? '',
            fromAccountId: fromAccount.ledgerAccountId,
            toAccountId: toAccount.ledgerAccountId,
            fromAmount: createMoney(
              parsed.data.amountMinor,
              fromAccount.currency,
            ),
            toAmount: createMoney(
              parsed.data.toAmountMinor,
              toAccount.currency,
            ),
            balancingCurrency:
              preference.rows[0]?.primaryCurrency ?? fromAccount.currency,
            clearingAccountId,
            exchangeDifferenceIncomeAccountId: exchangeIncomeId,
            exchangeDifferenceExpenseAccountId: exchangeExpenseId,
            rate: resolved.rate,
            source: resolved.source,
            effectiveOn: resolved.effectiveOn,
          });
          journal = postedFx.journal;
          snapshot = postedFx.snapshot;
          destinationAmountMinor = parsed.data.toAmountMinor;
          destinationCurrency = toAccount.currency;
          transactions = [
            {
              financialAccountId: fromAccount.id,
              payee,
              notes,
              originalAmountMinor: parsed.data.amountMinor,
              originalCurrency: fromAccount.currency,
              categoryId: null,
              transferId,
            },
            {
              financialAccountId: toAccount.id,
              payee,
              notes,
              originalAmountMinor: parsed.data.toAmountMinor,
              originalCurrency: toAccount.currency,
              categoryId: null,
              transferId,
            },
          ];
        }
        balanceAccountId = fromAccount.id;
        responseAccountId = fromAccount.id;
      } else if (parsed.data.kind === 'card_payment') {
        const fromAccount = await loadFinancialAccount(
          database,
          workspaceId,
          parsed.data.fromAccountId,
        );
        const cardAccount = await loadFinancialAccount(
          database,
          workspaceId,
          parsed.data.cardAccountId,
        );
        if (
          !fromAccount ||
          !cardAccount ||
          fromAccount.kind === 'credit_card' ||
          cardAccount.kind !== 'credit_card' ||
          fromAccount.currency !== parsed.data.currency ||
          cardAccount.currency !== parsed.data.currency
        ) {
          return invalid();
        }
        journal = buildCardPaymentJournal({
          date: parsed.data.date,
          memo: parsed.data.memo ?? parsed.data.payee ?? '',
          fromAccountId: fromAccount.ledgerAccountId,
          cardAccountId: cardAccount.ledgerAccountId,
          amountMinor: parsed.data.amountMinor,
          currency: parsed.data.currency,
        });
        const transferId = crypto.randomUUID();
        transactions = [
          {
            financialAccountId: fromAccount.id,
            payee,
            notes,
            originalAmountMinor: parsed.data.amountMinor,
            originalCurrency: parsed.data.currency,
            categoryId: null,
            transferId,
          },
          {
            financialAccountId: cardAccount.id,
            payee,
            notes,
            originalAmountMinor: parsed.data.amountMinor,
            originalCurrency: parsed.data.currency,
            categoryId: null,
            transferId,
          },
        ];
        balanceAccountId = cardAccount.id;
        responseAccountId = cardAccount.id;
      } else {
        const financialAccount = await loadFinancialAccount(
          database,
          workspaceId,
          parsed.data.accountId,
        );
        const equityAccountId = await loadSystemAccountId(
          database,
          workspaceId,
          'opening_balance_equity',
        );
        if (
          !financialAccount ||
          !equityAccountId ||
          financialAccount.currency !== parsed.data.currency
        ) {
          return invalid();
        }
        journal = buildOpeningBalanceJournal({
          date: parsed.data.date,
          memo: parsed.data.memo ?? '',
          accountId: financialAccount.ledgerAccountId,
          equityAccountId,
          amountMinor: parsed.data.amountMinor,
          currency: parsed.data.currency,
          accountKind:
            financialAccount.kind === 'credit_card' ? 'liability' : 'asset',
        });
        transactions = [
          {
            financialAccountId: financialAccount.id,
            payee: '',
            notes: '',
            originalAmountMinor: parsed.data.amountMinor,
            originalCurrency: parsed.data.currency,
            categoryId: null,
            transferId: null,
          },
        ];
        balanceAccountId = financialAccount.id;
        responseAccountId = financialAccount.id;
      }
    } catch {
      return invalid();
    }

    const client = await database.connect();
    let posted: { journalId: string; transactionIds: string[] };
    try {
      await client.query('BEGIN');
      posted = await persistPostedJournal(client, {
        userId,
        workspaceId,
        journal,
        source: parsed.data.kind,
        transactions,
        ...(snapshot ? { snapshot } : {}),
      });
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return invalid();
    } finally {
      client.release();
    }

    const accounts = await listAccounts(database, workspaceId);
    const updated = accounts.find((item) => item.id === balanceAccountId);
    const postedId = posted.transactionIds[0];
    if (postedId && onLedgerEvent) {
      await onLedgerEvent({
        userId,
        eventType: 'transaction.posted',
        transactionId: postedId,
        workspaceId,
      });
    }
    return c.json({
      id: posted.transactionIds[0],
      journalId: posted.journalId,
      kind: responseKind,
      accountId: responseAccountId,
      categoryId: responseCategoryId,
      originalAmountMinor: parsed.data.amountMinor,
      originalCurrency: parsed.data.currency,
      payee,
      notes,
      balanceMinor: updated?.balanceMinor ?? 0,
      ...(snapshot
        ? {
            destinationAmountMinor,
            destinationCurrency,
            fxNumerator: snapshot.rate.numerator,
            fxDenominator: snapshot.rate.denominator,
            fxSource: snapshot.source,
            fxEffectiveOn: snapshot.effectiveOn,
          }
        : {}),
    });
  });

  app.post(`${prefix}/transactions/:id/reverse`, async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }
    const parsed = reverseSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Ledger posting is unavailable', 404);
    }
    const access = await scopedAccess(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }

    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const original = await database.query<{
      id: string;
      journalId: string;
      financialAccountId: string;
      payee: string;
      notes: string;
      originalAmountMinor: string | number;
      originalCurrency: string;
      categoryId: string | null;
      reversed: boolean;
    }>(
      `SELECT id, "journalId", "financialAccountId", payee, notes, "originalAmountMinor", "originalCurrency", "categoryId", reversed
       FROM "ledger_transaction"
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), workspaceId],
    );
    const transaction = original.rows[0];
    if (!transaction) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }

    const journalRow = await database.query<{
      date: string;
      memo: string;
      status: string;
      reversedByJournalId: string | null;
    }>(
      'SELECT date, memo, status, "reversedByJournalId" FROM "journal_entry" WHERE id = $1 AND "workspaceId" = $2',
      [transaction.journalId, workspaceId],
    );
    const sourceJournal = journalRow.rows[0];
    if (
      !sourceJournal ||
      sourceJournal.status !== 'posted' ||
      sourceJournal.reversedByJournalId ||
      transaction.reversed
    ) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }

    const postingRows = await database.query<{
      ledgerAccountId: string;
      direction: 'debit' | 'credit';
      amountMinor: string | number;
      currency: string;
    }>(
      'SELECT "ledgerAccountId", direction, "amountMinor", currency FROM posting WHERE "journalId" = $1',
      [transaction.journalId],
    );
    let reversing: JournalDraft;
    try {
      reversing = reverseJournal(
        {
          date: sourceJournal.date,
          memo: sourceJournal.memo,
          lines: postingRows.rows.map((line) =>
            createPostingLine(
              line.ledgerAccountId,
              line.direction,
              asSafeInteger(line.amountMinor),
              line.currency,
            ),
          ),
        },
        parsed.data.date,
        parsed.data.memo ?? `Reversal of ${sourceJournal.memo}`.trim(),
      );
    } catch {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }

    const related = await database.query<{
      financialAccountId: string;
      payee: string;
      notes: string;
      originalAmountMinor: string | number;
      originalCurrency: string;
      categoryId: string | null;
    }>(
      `SELECT "financialAccountId", payee, notes, "originalAmountMinor", "originalCurrency", "categoryId"
       FROM "ledger_transaction"
       WHERE "journalId" = $1 AND "workspaceId" = $2
       ORDER BY id`,
      [transaction.journalId, workspaceId],
    );

    const client = await database.connect();
    let posted: { journalId: string; transactionIds: string[] };
    try {
      await client.query('BEGIN');
      posted = await persistPostedJournal(client, {
        userId,
        workspaceId,
        journal: reversing,
        source: 'reversal',
        transactions: related.rows.map((row) => ({
          financialAccountId: row.financialAccountId,
          payee: row.payee,
          notes: row.notes,
          originalAmountMinor: asSafeInteger(row.originalAmountMinor),
          originalCurrency: row.originalCurrency,
          categoryId: row.categoryId,
          transferId: null,
        })),
      });
      const linked = await client.query(
        'UPDATE "journal_entry" SET "reversedByJournalId" = $1 WHERE id = $2 AND "workspaceId" = $3 AND "reversedByJournalId" IS NULL',
        [posted.journalId, transaction.journalId, workspaceId],
      );
      if (linked.rowCount !== 1) {
        throw new Error('Journal already reversed');
      }
      await client.query(
        'UPDATE "ledger_transaction" SET reversed = true WHERE "journalId" = $1 AND "workspaceId" = $2',
        [transaction.journalId, workspaceId],
      );
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    } finally {
      client.release();
    }

    const accounts = await listAccounts(database, workspaceId);
    const updated = accounts.find(
      (item) => item.id === transaction.financialAccountId,
    );
    if (onLedgerEvent) {
      await onLedgerEvent({
        userId,
        eventType: 'transaction.reversed',
        transactionId: transaction.id,
        workspaceId,
      });
    }
    return c.json({
      id: posted.transactionIds[0],
      reversedTransactionId: transaction.id,
      journalId: posted.journalId,
      originalJournalId: transaction.journalId,
      balanceMinor: updated?.balanceMinor ?? 0,
    });
  });

  if (!publicSurface) {
    app.patch(`${prefix}/journals/:id`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      if (!database) {
        return jsonError('not_found', 'Ledger posting is unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }
      const journal = await database.query<{ id: string }>(
        'SELECT id FROM "journal_entry" WHERE id = $1 AND "workspaceId" = $2',
        [c.req.param('id'), access.access.workspaceId],
      );
      if (!journal.rows[0]) {
        return jsonError('not_found', 'Journal not found', 404);
      }
      return jsonError(
        'journal_immutable',
        'Posted journals cannot be edited in place',
        409,
      );
    });

    app.post(`${prefix}/reconciliations`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      const parsed = reconciliationStartSchema.safeParse(body);
      if (!parsed.success) {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      if (!database) {
        return jsonError('not_found', 'Reconciliation is unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }
      const workspaceId = access.access.workspaceId;
      const account = await loadFinancialAccount(
        database,
        workspaceId,
        parsed.data.accountId,
      );
      if (!account || account.currency !== parsed.data.statementCurrency) {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      const sessionId = crypto.randomUUID();
      await database.query(
        `INSERT INTO "reconciliation_session"
        (id, "userId", "workspaceId", "financialAccountId", "statementDate", "statementBalanceMinor", "statementCurrency", status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')`,
        [
          sessionId,
          access.access.userId,
          workspaceId,
          account.id,
          parsed.data.statementDate,
          parsed.data.statementBalanceMinor,
          parsed.data.statementCurrency,
        ],
      );
      const clearedTotalMinor = await clearedAccountTotal(
        database,
        workspaceId,
        account.id,
        parsed.data.statementDate,
      );
      return c.json({
        id: sessionId,
        accountId: account.id,
        statementDate: parsed.data.statementDate,
        statementBalanceMinor: parsed.data.statementBalanceMinor,
        statementCurrency: parsed.data.statementCurrency,
        status: 'open',
        clearedTotalMinor,
        differenceMinor: clearedTotalMinor - parsed.data.statementBalanceMinor,
      });
    });

    app.post(`${prefix}/reconciliations/:id/clear`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      const parsed = reconciliationClearSchema.safeParse(body);
      if (!parsed.success) {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      if (!database) {
        return jsonError('not_found', 'Reconciliation is unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }
      const session = await database.query<{
        id: string;
        financialAccountId: string;
        statementDate: string;
        statementBalanceMinor: string | number;
        status: string;
      }>(
        `SELECT id, "financialAccountId", "statementDate"::text AS "statementDate", "statementBalanceMinor", status
       FROM "reconciliation_session"
       WHERE id = $1 AND "workspaceId" = $2`,
        [c.req.param('id'), access.access.workspaceId],
      );
      const row = session.rows[0];
      if (!row || row.status !== 'open') {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      await database.query(
        `UPDATE "ledger_transaction"
       SET cleared = true
       WHERE "workspaceId" = $1
         AND "financialAccountId" = $2
         AND id = ANY($3::text[])`,
        [
          access.access.workspaceId,
          row.financialAccountId,
          parsed.data.transactionIds,
        ],
      );
      const clearedTotalMinor = await clearedAccountTotal(
        database,
        access.access.workspaceId,
        row.financialAccountId,
        row.statementDate.slice(0, 10),
      );
      const statementBalanceMinor = asSafeInteger(row.statementBalanceMinor);
      return c.json({
        id: row.id,
        status: 'open',
        clearedTotalMinor,
        differenceMinor: clearedTotalMinor - statementBalanceMinor,
      });
    });

    app.post(`${prefix}/reconciliations/:id/finish`, async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      if (!database) {
        return jsonError('not_found', 'Reconciliation is unavailable', 404);
      }
      const access = await scopedAccess(
        c.req.raw.headers,
        result.session.user.id,
        true,
      );
      if ('error' in access) {
        return access.error;
      }
      const session = await database.query<{
        id: string;
        financialAccountId: string;
        statementDate: string;
        statementBalanceMinor: string | number;
        status: string;
      }>(
        `SELECT id, "financialAccountId", "statementDate"::text AS "statementDate", "statementBalanceMinor", status
       FROM "reconciliation_session"
       WHERE id = $1 AND "workspaceId" = $2`,
        [c.req.param('id'), access.access.workspaceId],
      );
      const row = session.rows[0];
      if (!row || row.status !== 'open') {
        return jsonError(
          'invalid_reconciliation',
          'Reconciliation is invalid',
          400,
        );
      }
      const clearedTotalMinor = await clearedAccountTotal(
        database,
        access.access.workspaceId,
        row.financialAccountId,
        row.statementDate.slice(0, 10),
      );
      const statementBalanceMinor = asSafeInteger(row.statementBalanceMinor);
      const differenceMinor = clearedTotalMinor - statementBalanceMinor;
      if (differenceMinor !== 0) {
        return Response.json(
          {
            error: {
              code: 'reconciliation_mismatch',
              message: 'Cleared total does not match the statement',
            },
            differenceMinor,
            clearedTotalMinor,
          },
          { status: 400 },
        );
      }
      const client = await database.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `UPDATE "reconciliation_session" SET status = 'finished' WHERE id = $1 AND "workspaceId" = $2`,
          [row.id, access.access.workspaceId],
        );
        await writeAuditEvent(client, {
          userId: access.access.userId,
          workspaceId: access.access.workspaceId,
          action: 'reconciliation.finish',
          entityType: 'reconciliation_session',
          entityId: row.id,
        });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return c.json({
        id: row.id,
        status: 'finished',
        clearedTotalMinor,
        differenceMinor: 0,
      });
    });
  }
}
