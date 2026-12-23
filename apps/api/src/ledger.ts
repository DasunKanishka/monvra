import { buildIncomeExpenseJournal, getCurrency } from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';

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

const transactionCreateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(['income', 'expense']),
  accountId: z.string().min(1),
  categoryId: z.string().min(1).optional(),
  amountMinor: z.number().int().positive(),
  currency: z.string(),
  payee: z.string().optional(),
  notes: z.string().optional(),
  memo: z.string().optional(),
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
): Promise<void> {
  const existing = await database.query<{ systemKey: string }>(
    'SELECT "systemKey" FROM "ledger_account" WHERE "userId" = $1 AND system = true',
    [userId],
  );
  const present = new Set(existing.rows.map((row) => row.systemKey));

  for (const account of SYSTEM_ACCOUNTS) {
    if (present.has(account.key)) {
      continue;
    }
    await database.query(
      'INSERT INTO "ledger_account" (id, "userId", name, type, system, "systemKey") VALUES ($1, $2, $3, $4, true, $5)',
      [crypto.randomUUID(), userId, account.name, account.type, account.key],
    );
  }
}

async function listAccounts(database: Pool, userId: string) {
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
            AND journal."userId" = fa."userId"
        )
      WHERE fa."userId" = $1
      GROUP BY fa.id, fa.name, fa.kind, fa.currency, fa."ledgerAccountId", fa.archived
      ORDER BY fa.name`,
    [userId],
  );
  return result.rows.map(serializeAccount);
}

export function registerLedgerRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, requireEnrolledSession } = options;

  app.get('/api/ledger/accounts', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Ledger accounts are unavailable', 404);
    }
    await ensureSystemAccounts(database, result.session.user.id);
    return c.json({
      accounts: await listAccounts(database, result.session.user.id),
    });
  });

  app.post('/api/ledger/accounts', async (c) => {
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

    const userId = result.session.user.id;
    await ensureSystemAccounts(database, userId);
    const ledgerAccountId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const ledgerType =
      parsed.data.kind === 'credit_card' ? 'liability' : 'asset';
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO "ledger_account" (id, "userId", name, type, system, currency) VALUES ($1, $2, $3, $4, false, $5)',
        [
          ledgerAccountId,
          userId,
          parsed.data.name,
          ledgerType,
          parsed.data.currency,
        ],
      );
      await client.query(
        'INSERT INTO "financial_account" (id, "userId", name, kind, currency, "ledgerAccountId") VALUES ($1, $2, $3, $4, $5, $6)',
        [
          accountId,
          userId,
          parsed.data.name,
          parsed.data.kind,
          parsed.data.currency,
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
      id: accountId,
      name: parsed.data.name,
      kind: parsed.data.kind,
      currency: parsed.data.currency,
      ledgerAccountId,
      archived: false,
      balanceMinor: 0,
    });
  });

  app.get('/api/ledger/categories', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Ledger categories are unavailable', 404);
    }
    await ensureSystemAccounts(database, result.session.user.id);
    const rows = await database.query<CategoryRow>(
      'SELECT id, name, kind, "parentId", "ledgerAccountId", archived FROM "category" WHERE "userId" = $1 ORDER BY name',
      [result.session.user.id],
    );
    return c.json({ categories: rows.rows.map(serializeCategory) });
  });

  app.post('/api/ledger/categories', async (c) => {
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

    const userId = result.session.user.id;
    await ensureSystemAccounts(database, userId);

    if (parsed.data.parentId) {
      const parent = await database.query<{ id: string; kind: string }>(
        'SELECT id, kind FROM "category" WHERE id = $1 AND "userId" = $2',
        [parsed.data.parentId, userId],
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
        'INSERT INTO "ledger_account" (id, "userId", name, type, system) VALUES ($1, $2, $3, $4, false)',
        [ledgerAccountId, userId, parsed.data.name, parsed.data.kind],
      );
      await client.query(
        'INSERT INTO "category" (id, "userId", name, kind, "parentId", "ledgerAccountId") VALUES ($1, $2, $3, $4, $5, $6)',
        [
          categoryId,
          userId,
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

  app.post('/api/ledger/transactions', async (c) => {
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

    const userId = result.session.user.id;
    await ensureSystemAccounts(database, userId);

    const account = await database.query<{
      id: string;
      currency: string;
      ledgerAccountId: string;
    }>(
      'SELECT id, currency, "ledgerAccountId" FROM "financial_account" WHERE id = $1 AND "userId" = $2',
      [parsed.data.accountId, userId],
    );
    const financialAccount = account.rows[0];
    if (!financialAccount) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }
    if (financialAccount.currency !== parsed.data.currency) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }

    let categoryAccountId: string | undefined;
    if (parsed.data.categoryId) {
      const category = await database.query<{
        kind: string;
        ledgerAccountId: string;
      }>(
        'SELECT kind, "ledgerAccountId" FROM "category" WHERE id = $1 AND "userId" = $2',
        [parsed.data.categoryId, userId],
      );
      if (!category.rows[0] || category.rows[0].kind !== parsed.data.kind) {
        return jsonError('invalid_transaction', 'Transaction is invalid', 400);
      }
      categoryAccountId = category.rows[0].ledgerAccountId;
    } else {
      const systemKey =
        parsed.data.kind === 'expense'
          ? 'uncategorised_expense'
          : 'uncategorised_income';
      const system = await database.query<{ id: string }>(
        'SELECT id FROM "ledger_account" WHERE "userId" = $1 AND "systemKey" = $2',
        [userId, systemKey],
      );
      categoryAccountId = system.rows[0]?.id;
    }
    if (!categoryAccountId) {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }

    let journal;
    try {
      journal = buildIncomeExpenseJournal({
        date: parsed.data.date,
        memo: parsed.data.memo ?? parsed.data.payee ?? '',
        kind: parsed.data.kind,
        accountId: financialAccount.ledgerAccountId,
        categoryAccountId,
        amountMinor: parsed.data.amountMinor,
        currency: parsed.data.currency,
      });
    } catch {
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    }

    const journalId = crypto.randomUUID();
    const transactionId = crypto.randomUUID();
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO "journal_entry" (id, "userId", date, status, source, memo) VALUES ($1, $2, $3, $4, $5, $6)',
        [
          journalId,
          userId,
          journal.date,
          'posted',
          parsed.data.kind,
          journal.memo,
        ],
      );
      for (const line of journal.lines) {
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
      await client.query(
        'INSERT INTO "ledger_transaction" (id, "userId", "journalId", "financialAccountId", payee, notes, "originalAmountMinor", "originalCurrency", "categoryId") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [
          transactionId,
          userId,
          journalId,
          financialAccount.id,
          parsed.data.payee ?? '',
          parsed.data.notes ?? '',
          parsed.data.amountMinor,
          parsed.data.currency,
          parsed.data.categoryId ?? null,
        ],
      );
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return jsonError('invalid_transaction', 'Transaction is invalid', 400);
    } finally {
      client.release();
    }

    const accounts = await listAccounts(database, userId);
    const updated = accounts.find((item) => item.id === financialAccount.id);
    return c.json({
      id: transactionId,
      journalId,
      kind: parsed.data.kind,
      accountId: financialAccount.id,
      categoryId: parsed.data.categoryId ?? null,
      originalAmountMinor: parsed.data.amountMinor,
      originalCurrency: parsed.data.currency,
      payee: parsed.data.payee ?? '',
      notes: parsed.data.notes ?? '',
      balanceMinor: updated?.balanceMinor ?? 0,
    });
  });
}
