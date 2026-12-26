import {
  assertBalancedJournal,
  assertSplitTotal,
  buildIncomeExpenseJournal,
  buildOpeningBalanceJournal,
  buildTransferJournal,
  createMoney,
  createPostingLine,
  mapActualExport,
  mapFireflyExport,
  type JournalDraft,
  type MigrationDraft,
} from '@monvra/domain';
import type { FileStore } from '@monvra/infra-files';
import type { Hono } from 'hono';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { ensureSystemAccounts, persistPostedJournal } from './ledger.js';
import { logInfo } from './log.js';
import {
  decodeActualZip,
  decodeFireflyFiles,
  MAX_FIREFLY_CSV_CHARS,
  MAX_MIGRATION_BASE64_CHARS,
  MAX_MIGRATION_BYTES,
} from './migration-decode.js';
import { requireWorkspaceAccess } from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const actualPreviewSchema = z.object({
  source: z.literal('actual'),
  contentsBase64: z.string().min(1).max(MAX_MIGRATION_BASE64_CHARS),
});

const fireflyPreviewSchema = z.object({
  source: z.literal('firefly'),
  files: z
    .array(
      z.object({
        name: z.string().min(1).max(256),
        contents: z.string().min(1).max(MAX_FIREFLY_CSV_CHARS),
      }),
    )
    .min(1)
    .max(12),
});

const previewSchema = z.discriminatedUnion('source', [
  actualPreviewSchema,
  fireflyPreviewSchema,
]);

type StoredMigration =
  | { source: 'actual'; contentsBase64: string }
  | {
      source: 'firefly';
      files: Array<{ name: string; contents: string }>;
    };

function migrationKey(workspaceId: string, batchId: string): string {
  return `migrations/${workspaceId}/${batchId}`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function unsupportedActualMigration(): Response {
  return jsonError(
    'unsupported_feature',
    'Actual Budget migration is not supported on Cloudflare Workers. Use the Monvra container to import this file. Your existing data has not changed.',
    501,
  );
}

function decodeBase64(contentsBase64: string): Uint8Array {
  if (
    contentsBase64.length === 0 ||
    contentsBase64.length > MAX_MIGRATION_BASE64_CHARS ||
    contentsBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(contentsBase64)
  ) {
    throw new Error('Migration upload is invalid');
  }
  const bytes = Buffer.from(contentsBase64, 'base64');
  if (
    bytes.length === 0 ||
    bytes.length > MAX_MIGRATION_BYTES ||
    bytes.toString('base64') !== contentsBase64
  ) {
    throw new Error('Migration upload is invalid');
  }
  return bytes;
}

async function fallbackCurrency(
  database: Pool,
  userId: string,
): Promise<string> {
  const preference = await database.query<{ primaryCurrency: string }>(
    'SELECT "primaryCurrency" FROM "user" WHERE id = $1',
    [userId],
  );
  return preference.rows[0]?.primaryCurrency ?? 'LKR';
}

async function workspaceIsEmpty(
  database: Pool,
  workspaceId: string,
): Promise<boolean> {
  const existing = await database.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "financial_account" WHERE "workspaceId" = $1',
    [workspaceId],
  );
  return existing.rows[0]?.count === '0';
}

function mapStored(stored: StoredMigration, currency: string): MigrationDraft {
  if (stored.source === 'actual') {
    return mapActualExport(
      decodeActualZip(decodeBase64(stored.contentsBase64), currency),
    );
  }
  return mapFireflyExport(decodeFireflyFiles(stored.files, currency));
}

function monthEnd(startOn: string): string {
  const year = Number(startOn.slice(0, 4));
  const month = Number(startOn.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${startOn.slice(0, 8)}${String(last).padStart(2, '0')}`;
}

async function loadSystemAccountId(
  client: PoolClient,
  workspaceId: string,
  systemKey: string,
): Promise<string> {
  const system = await client.query<{ id: string }>(
    'SELECT id FROM "ledger_account" WHERE "workspaceId" = $1 AND "systemKey" = $2',
    [workspaceId, systemKey],
  );
  const id = system.rows[0]?.id;
  if (!id) {
    throw new Error('System account is missing');
  }
  return id;
}

export async function listOwnerMigrationBatchIds(
  database: Pool,
  userId: string,
): Promise<string[]> {
  const workspaceId = `personal-${userId}`;
  const batches = await database.query<{ id: string }>(
    'SELECT id FROM "migration_batch" WHERE "workspaceId" = $1',
    [workspaceId],
  );
  return batches.rows.map((batch) => batch.id);
}

export async function deleteOwnerMigrationFiles(
  files: FileStore,
  userId: string,
  batchIds: string[],
): Promise<void> {
  const workspaceId = `personal-${userId}`;
  for (const batchId of batchIds) {
    await files.delete(migrationKey(workspaceId, batchId));
  }
}

export async function loadOwnerMigrationExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  const scoped = workspaceId ?? `personal-${userId}`;
  const batches = await database.query<{
    id: string;
    source: string;
    fileHash: string;
    status: string;
    createdAt: Date | string;
  }>(
    `SELECT id, source, "fileHash", status, "createdAt"
       FROM "migration_batch" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [scoped],
  );
  const report = await database.query<{
    batchId: string;
    sourceKind: string;
    sourceId: string;
    reason: string;
    imported: boolean;
  }>(
    `SELECT item."batchId", item."sourceKind", item."sourceId", item.reason, item.imported
       FROM "migration_report_item" item
       JOIN "migration_batch" batch ON batch.id = item."batchId"
      WHERE batch."workspaceId" = $1
      ORDER BY item.id`,
    [scoped],
  );
  return {
    migrationBatches: batches.rows.map((row) => ({
      id: row.id,
      source: row.source,
      fileHash: row.fileHash,
      status: row.status,
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : row.createdAt,
    })),
    migrationReportItems: report.rows,
  };
}

async function commitDraft(
  client: PoolClient,
  input: {
    userId: string;
    workspaceId: string;
    draft: MigrationDraft;
  },
): Promise<void> {
  const accountIds = new Map<
    string,
    {
      id: string;
      ledgerAccountId: string;
      kind: 'bank' | 'cash' | 'credit_card';
      currency: string;
    }
  >();
  const categoryIds = new Map<
    string,
    {
      id: string;
      ledgerAccountId: string;
      kind: 'income' | 'expense';
      name: string;
    }
  >();
  const tagIds = new Map<string, string>();

  for (const account of input.draft.accounts) {
    const ledgerAccountId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const ledgerType = account.kind === 'credit_card' ? 'liability' : 'asset';
    await client.query(
      'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system, currency) VALUES ($1, $2, $3, $4, $5, false, $6)',
      [
        ledgerAccountId,
        input.userId,
        input.workspaceId,
        account.name,
        ledgerType,
        account.currency,
      ],
    );
    await client.query(
      'INSERT INTO "financial_account" (id, "userId", "workspaceId", name, kind, currency, "ledgerAccountId", archived) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [
        accountId,
        input.userId,
        input.workspaceId,
        account.name,
        account.kind,
        account.currency,
        ledgerAccountId,
        account.archived,
      ],
    );
    accountIds.set(account.sourceId, {
      id: accountId,
      ledgerAccountId,
      kind: account.kind,
      currency: account.currency,
    });
  }

  for (const category of input.draft.categories) {
    const ledgerAccountId = crypto.randomUUID();
    const categoryId = crypto.randomUUID();
    await client.query(
      'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system) VALUES ($1, $2, $3, $4, $5, false)',
      [
        ledgerAccountId,
        input.userId,
        input.workspaceId,
        category.name,
        category.kind,
      ],
    );
    await client.query(
      'INSERT INTO "category" (id, "userId", "workspaceId", name, kind, "parentId", "ledgerAccountId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [
        categoryId,
        input.userId,
        input.workspaceId,
        category.name,
        category.kind,
        null,
        ledgerAccountId,
      ],
    );
    categoryIds.set(category.sourceId, {
      id: categoryId,
      ledgerAccountId,
      kind: category.kind,
      name: category.name,
    });
  }

  for (const tag of input.draft.tags) {
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM "tag" WHERE "workspaceId" = $1 AND name = $2',
      [input.workspaceId, tag.name],
    );
    const tagId = existing.rows[0]?.id ?? crypto.randomUUID();
    if (!existing.rows[0]) {
      await client.query(
        'INSERT INTO "tag" (id, "userId", "workspaceId", name) VALUES ($1, $2, $3, $4)',
        [tagId, input.userId, input.workspaceId, tag.name],
      );
    }
    tagIds.set(tag.name, tagId);
  }

  const equityAccountId = await loadSystemAccountId(
    client,
    input.workspaceId,
    'opening_balance_equity',
  );

  for (const transaction of input.draft.transactions) {
    const account = accountIds.get(transaction.accountSourceId);
    if (!account || account.currency !== transaction.currency) {
      throw new Error('Migration account is missing');
    }
    const amountMinor = Math.abs(transaction.amountMinor);
    if (amountMinor <= 0) {
      throw new Error('Migration amount is invalid');
    }

    let journal: JournalDraft;
    let transactions: Array<{
      financialAccountId: string;
      payee: string;
      notes: string;
      originalAmountMinor: number;
      originalCurrency: string;
      categoryId: string | null;
      transferId: string | null;
      rawDescription: string;
      splits?: Array<{
        categoryId: string;
        amountMinor: number;
        currency: string;
      }>;
    }>;
    let source: string;

    if (transaction.kind === 'transfer') {
      const destination = transaction.toAccountSourceId
        ? accountIds.get(transaction.toAccountSourceId)
        : undefined;
      if (!destination || destination.currency !== transaction.currency) {
        throw new Error('Migration transfer is incomplete');
      }
      journal = buildTransferJournal({
        date: transaction.postedOn,
        memo: transaction.description,
        fromAccountId: account.ledgerAccountId,
        toAccountId: destination.ledgerAccountId,
        amountMinor,
        currency: transaction.currency,
      });
      const transferId = crypto.randomUUID();
      transactions = [
        {
          financialAccountId: account.id,
          payee: transaction.description,
          notes: transaction.notes,
          originalAmountMinor: amountMinor,
          originalCurrency: transaction.currency,
          categoryId: null,
          transferId,
          rawDescription: transaction.description,
        },
        {
          financialAccountId: destination.id,
          payee: transaction.description,
          notes: transaction.notes,
          originalAmountMinor: amountMinor,
          originalCurrency: transaction.currency,
          categoryId: null,
          transferId,
          rawDescription: transaction.description,
        },
      ];
      source = 'transfer';
    } else if (transaction.kind === 'opening_balance') {
      journal = buildOpeningBalanceJournal({
        date: transaction.postedOn,
        memo: transaction.description,
        accountId: account.ledgerAccountId,
        equityAccountId,
        amountMinor,
        currency: transaction.currency,
        accountKind: account.kind === 'credit_card' ? 'liability' : 'asset',
      });
      transactions = [
        {
          financialAccountId: account.id,
          payee: transaction.description,
          notes: transaction.notes,
          originalAmountMinor: amountMinor,
          originalCurrency: transaction.currency,
          categoryId: null,
          transferId: null,
          rawDescription: transaction.description,
        },
      ];
      source = 'opening_balance';
    } else {
      const kind = transaction.kind;
      if (transaction.splits.length > 0) {
        const splits = [];
        const lines = [];
        for (const split of transaction.splits) {
          const splitAmount = Math.abs(split.amountMinor);
          const mapped = split.categorySourceId
            ? categoryIds.get(split.categorySourceId)
            : undefined;
          const categoryAccountId =
            mapped?.ledgerAccountId ??
            (await loadSystemAccountId(
              client,
              input.workspaceId,
              kind === 'income'
                ? 'uncategorised_income'
                : 'uncategorised_expense',
            ));
          splits.push({
            categoryId:
              mapped?.id ??
              (
                await client.query<{ id: string }>(
                  `SELECT c.id FROM "category" c
                     JOIN "ledger_account" a ON a.id = c."ledgerAccountId"
                    WHERE a.id = $1`,
                  [categoryAccountId],
                )
              ).rows[0]?.id ??
              '',
            amountMinor: splitAmount,
            currency: transaction.currency,
          });
          lines.push(
            createPostingLine(
              categoryAccountId,
              kind === 'expense' ? 'debit' : 'credit',
              splitAmount,
              transaction.currency,
            ),
          );
        }
        assertSplitTotal(
          amountMinor,
          splits.map((split) => createMoney(split.amountMinor, split.currency)),
        );
        lines.push(
          createPostingLine(
            account.ledgerAccountId,
            kind === 'expense' ? 'credit' : 'debit',
            amountMinor,
            transaction.currency,
          ),
        );
        journal = {
          date: transaction.postedOn,
          memo: transaction.description,
          lines,
        };
        assertBalancedJournal(journal);
        transactions = [
          {
            financialAccountId: account.id,
            payee: transaction.description,
            notes: transaction.notes,
            originalAmountMinor: amountMinor,
            originalCurrency: transaction.currency,
            categoryId: null,
            transferId: null,
            rawDescription: transaction.description,
            splits: splits.filter((split) => split.categoryId),
          },
        ];
      } else {
        const mapped = transaction.categorySourceId
          ? categoryIds.get(transaction.categorySourceId)
          : undefined;
        if (mapped && mapped.kind !== kind) {
          throw new Error('Migration category is invalid');
        }
        const categoryAccountId =
          mapped?.ledgerAccountId ??
          (await loadSystemAccountId(
            client,
            input.workspaceId,
            kind === 'income'
              ? 'uncategorised_income'
              : 'uncategorised_expense',
          ));
        journal = buildIncomeExpenseJournal({
          date: transaction.postedOn,
          memo: transaction.description,
          kind,
          accountId: account.ledgerAccountId,
          categoryAccountId,
          amountMinor,
          currency: transaction.currency,
        });
        transactions = [
          {
            financialAccountId: account.id,
            payee: transaction.description,
            notes: transaction.notes,
            originalAmountMinor: amountMinor,
            originalCurrency: transaction.currency,
            categoryId: mapped?.id ?? null,
            transferId: null,
            rawDescription: transaction.description,
          },
        ];
      }
      source = kind;
    }

    const posted = await persistPostedJournal(client, {
      userId: input.userId,
      workspaceId: input.workspaceId,
      journal,
      source,
      transactions,
    });
    for (const transactionId of posted.transactionIds) {
      await client.query(
        'UPDATE "ledger_transaction" SET cleared = $1 WHERE id = $2',
        [transaction.cleared, transactionId],
      );
      for (const tagName of transaction.tagNames) {
        const tagId = tagIds.get(tagName);
        if (!tagId) {
          continue;
        }
        await client.query(
          `INSERT INTO "transaction_tag" ("transactionId", "tagId", "workspaceId")
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [transactionId, tagId, input.workspaceId],
        );
      }
    }
  }

  const periods = new Map<string, string>();
  for (const budget of input.draft.budgets) {
    const startOn = budget.startOn;
    const endOn =
      budget.endOn === budget.startOn ? monthEnd(budget.startOn) : budget.endOn;
    const periodKey = `${startOn}:${endOn}:${budget.currency}`;
    let periodId = periods.get(periodKey);
    if (!periodId) {
      periodId = crypto.randomUUID();
      await client.query(
        `INSERT INTO "budget_period" (id, "userId", "workspaceId", "startOn", "endOn", currency, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'open')`,
        [
          periodId,
          input.userId,
          input.workspaceId,
          startOn,
          endOn,
          budget.currency,
        ],
      );
      periods.set(periodKey, periodId);
    }
    const category = budget.categorySourceId
      ? categoryIds.get(budget.categorySourceId)
      : undefined;
    const envelopeId = crypto.randomUUID();
    await client.query(
      `INSERT INTO "envelope" (id, "userId", "workspaceId", name, "categoryId", "rolloverMode")
       VALUES ($1, $2, $3, $4, $5, 'none')`,
      [
        envelopeId,
        input.userId,
        input.workspaceId,
        category?.name ?? budget.name,
        category?.id ?? null,
      ],
    );
    await client.query(
      `INSERT INTO "budget_allocation"
        (id, "userId", "workspaceId", "periodId", "envelopeId", "allocatedMinor", "rolloverMinor", currency)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`,
      [
        crypto.randomUUID(),
        input.userId,
        input.workspaceId,
        periodId,
        envelopeId,
        Math.abs(budget.amountMinor),
        budget.currency,
      ],
    );
  }
}

export function registerMigrationRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    files: FileStore;
    requireEnrolledSession: SessionGate;
    actualBudgetSupported?: boolean;
  },
): void {
  const { database, files, requireEnrolledSession } = options;

  async function scoped(headers: Headers, userId: string, write = false) {
    return requireWorkspaceAccess(
      database,
      headers,
      userId,
      jsonError('not_found', 'Migration is unavailable', 404),
      write,
    );
  }

  app.post('/api/import/migration/preview', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }
    const parsed = previewSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Migration is unavailable', 404);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    if (!(await workspaceIsEmpty(database, access.access.workspaceId))) {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }

    if (
      parsed.data.source === 'actual' &&
      options.actualBudgetSupported === false
    ) {
      return unsupportedActualMigration();
    }
    const currency = await fallbackCurrency(database, access.access.userId);
    let draft: MigrationDraft;
    try {
      draft = mapStored(parsed.data, currency);
    } catch {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }

    const batchId = crypto.randomUUID();
    const stored = JSON.stringify(parsed.data);
    await database.query(
      `INSERT INTO "migration_batch"
        (id, "userId", "workspaceId", source, "fileHash", status)
       VALUES ($1, $2, $3, $4, $5, 'preview')`,
      [
        batchId,
        access.access.userId,
        access.access.workspaceId,
        parsed.data.source,
        await sha256Hex(stored),
      ],
    );
    await files.put(migrationKey(access.access.workspaceId, batchId), stored);
    for (const item of draft.report) {
      await database.query(
        `INSERT INTO "migration_report_item"
          (id, "batchId", "sourceKind", "sourceId", reason, imported)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          batchId,
          item.sourceKind,
          item.sourceId,
          item.reason,
          item.imported,
        ],
      );
    }
    logInfo('import.migration.preview', { previewed: true });
    return c.json({
      id: batchId,
      status: 'preview' as const,
      source: parsed.data.source,
      accounts: draft.accounts,
      categories: draft.categories,
      transactions: draft.transactions,
      budgets: draft.budgets,
      tags: draft.tags,
      report: draft.report,
    });
  });

  app.post('/api/import/migration/:id/commit', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Migration is unavailable', 404);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const batchId = c.req.param('id');
    const batch = await database.query<{
      id: string;
      status: string;
    }>(
      'SELECT id, status FROM "migration_batch" WHERE id = $1 AND "workspaceId" = $2',
      [batchId, access.access.workspaceId],
    );
    if (!batch.rows[0]) {
      return jsonError('not_found', 'Migration batch not found', 404);
    }
    if (batch.rows[0].status !== 'preview') {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }
    if (!(await workspaceIsEmpty(database, access.access.workspaceId))) {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }

    let stored: StoredMigration;
    try {
      stored = JSON.parse(
        await files.get(migrationKey(access.access.workspaceId, batchId)),
      ) as StoredMigration;
    } catch {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }

    if (stored.source === 'actual' && options.actualBudgetSupported === false) {
      return unsupportedActualMigration();
    }
    const currency = await fallbackCurrency(database, access.access.userId);
    let draft: MigrationDraft;
    try {
      draft = mapStored(stored, currency);
    } catch {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }

    await ensureSystemAccounts(
      database,
      access.access.userId,
      access.access.workspaceId,
    );
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query<{ status: string; expired: boolean }>(
        `SELECT status,
                "createdAt" < CURRENT_TIMESTAMP - interval '168 hours' AS expired
           FROM "migration_batch"
          WHERE id = $1 AND "workspaceId" = $2
          FOR UPDATE`,
        [batchId, access.access.workspaceId],
      );
      if (locked.rows[0]?.status !== 'preview' || locked.rows[0].expired) {
        throw new Error('Migration preview is unavailable');
      }
      await commitDraft(client, {
        userId: access.access.userId,
        workspaceId: access.access.workspaceId,
        draft,
      });
      await client.query(
        `UPDATE "migration_batch" SET status = 'committed' WHERE id = $1`,
        [batchId],
      );
      await client.query(
        'INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          crypto.randomUUID(),
          access.access.userId,
          access.access.workspaceId,
          access.access.userId,
          'migration.commit',
          'migration_batch',
          batchId,
        ],
      );
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return jsonError('invalid_import', 'Migration is invalid', 400);
    } finally {
      client.release();
    }

    await files.delete(migrationKey(access.access.workspaceId, batchId));
    logInfo('import.migration.commit', { committed: true });
    return c.json({ id: batchId, status: 'committed' as const });
  });

  app.post('/api/import/migration/:id/discard', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Migration is unavailable', 404);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const batchId = c.req.param('id');
    const batch = await database.query<{ id: string; status: string }>(
      'SELECT id, status FROM "migration_batch" WHERE id = $1 AND "workspaceId" = $2',
      [batchId, access.access.workspaceId],
    );
    if (!batch.rows[0]) {
      return jsonError('not_found', 'Migration batch not found', 404);
    }
    if (batch.rows[0].status !== 'preview') {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }
    const discarded = await database.query(
      `UPDATE "migration_batch" SET status = 'discarded'
        WHERE id = $1 AND status = 'preview'`,
      [batchId],
    );
    if (discarded.rowCount !== 1) {
      return jsonError('invalid_import', 'Migration is invalid', 400);
    }
    await files.delete(migrationKey(access.access.workspaceId, batchId));
    logInfo('import.migration.discard', { discarded: true });
    return c.json({ id: batchId, status: 'discarded' as const });
  });
}
