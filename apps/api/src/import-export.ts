import {
  buildIncomeExpenseJournal,
  createPostingLine,
  fingerprintImportLine,
  parseCamtStatement,
  parseMappedCsv,
  parseMt940Statement,
  parseOfxStatement,
  parseQifStatement,
  reverseJournal,
  type CsvColumnMap,
  type ParsedStatement,
  type ParsedStatementLine,
  type SpreadsheetColumnMap,
} from '@monvra/domain';
import type { FileStore } from '@monvra/infra-files';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { ensureSystemAccounts, persistPostedJournal } from './ledger.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';
import { suggestForImportLine } from './intelligence.js';
import { logInfo } from './log.js';
import {
  inspectSpreadsheet,
  MAX_SPREADSHEET_BASE64_CHARS,
  parseSpreadsheetPreview,
} from './spreadsheet-workbook.js';

const MAX_STATEMENT_CHARS = 512_000;

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const commitSchema = z.object({
  skipLineIds: z.array(z.string().min(1).max(128)).max(10_000).optional(),
});

const csvMappingSchema = z.object({
  date: z.string().min(1).max(128),
  amount: z.string().min(1).max(128),
  description: z.string().min(1).max(128),
});

const previewSchema = z.object({
  accountId: z.string().min(1).max(128),
  parser: z.enum(['csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940']),
  contents: z.string().min(1).max(MAX_STATEMENT_CHARS),
  mapping: csvMappingSchema.optional(),
});

const spreadsheetPreviewSchema = z.object({
  accountId: z.string().min(1).max(128),
  parser: z.enum(['xls', 'xlsx']),
  contentsBase64: z.string().min(1).max(MAX_SPREADSHEET_BASE64_CHARS),
  mapping: csvMappingSchema,
  worksheet: z.string().min(1).max(128).optional(),
});

const spreadsheetInspectSchema = z.object({
  parser: z.enum(['xls', 'xlsx']),
  contentsBase64: z.string().min(1).max(MAX_SPREADSHEET_BASE64_CHARS),
});

export function createMemoryFileStore(): FileStore {
  const files = new Map<string, string>();
  return {
    async put(key, contents) {
      files.set(key, contents);
    },
    async get(key) {
      const value = files.get(key);
      if (value === undefined) {
        throw new Error('File not found');
      }
      return value;
    },
    async delete(key) {
      files.delete(key);
    },
  };
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function loadOwnerImportExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const batches = await database.query<{
    id: string;
    financialAccountId: string;
    fileHash: string;
    parser: string;
    status: string;
    warnings: string;
    createdAt: Date | string;
  }>(
    `SELECT id, "financialAccountId", "fileHash", parser, status, warnings, "createdAt"
       FROM "import_batch" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [workspaceId],
  );
  const lines = await database.query<{
    id: string;
    batchId: string;
    sourceRow: number;
    rawDescription: string;
    postedOn: string;
    amountMinor: string | number;
    currency: string;
    fingerprint: string;
    skipped: boolean;
    duplicate: boolean;
    transactionId: string | null;
  }>(
    `SELECT id, "batchId", "sourceRow", "rawDescription", "postedOn"::text AS "postedOn",
            "amountMinor", currency, fingerprint, skipped, duplicate, "transactionId"
       FROM "import_line" WHERE "workspaceId" = $1 ORDER BY "batchId", "sourceRow"`,
    [workspaceId],
  );
  return {
    importBatches: batches.rows.map((row) => ({
      id: row.id,
      accountId: row.financialAccountId,
      fileHash: row.fileHash,
      parser: row.parser,
      status: row.status,
      warnings: row.warnings ? row.warnings.split('\n').filter(Boolean) : [],
      createdAt: row.createdAt,
    })),
    importLines: lines.rows.map((row) => ({
      id: row.id,
      batchId: row.batchId,
      sourceRow: row.sourceRow,
      rawDescription: row.rawDescription,
      postedOn: row.postedOn.slice(0, 10),
      amountMinor: asSafeInteger(row.amountMinor),
      currency: row.currency,
      fingerprint: row.fingerprint,
      skipped: row.skipped,
      duplicate: row.duplicate,
      transactionId: row.transactionId,
    })),
  };
}

export async function listOwnerImportBatchIds(
  database: Pool,
  userId: string,
): Promise<string[]> {
  const workspaceId = await workspaceIdForActor(database, userId);
  const batches = await database.query<{ id: string }>(
    'SELECT id FROM "import_batch" WHERE "workspaceId" = $1',
    [workspaceId],
  );
  return batches.rows.map((batch) => batch.id);
}

export async function deleteOwnerStatementFiles(
  files: FileStore,
  userId: string,
  batchIds: string[],
): Promise<void> {
  const workspaceId = `personal-${userId}`;
  for (const batchId of batchIds) {
    await files.delete(statementKey(workspaceId, batchId));
  }
}

async function loadPostedTransactions(database: Pool, workspaceId: string) {
  const rows = await database.query<{
    id: string;
    date: string;
    accountName: string;
    payee: string;
    rawDescription: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    reversed: boolean;
  }>(
    `SELECT t.id, j.date::text AS date, fa.name AS "accountName", t.payee,
            t."rawDescription", t."originalAmountMinor", t."originalCurrency", t.reversed
       FROM "ledger_transaction" t
       JOIN "journal_entry" j ON j.id = t."journalId"
       JOIN "financial_account" fa ON fa.id = t."financialAccountId"
      WHERE t."workspaceId" = $1
      ORDER BY j.date, t."createdAt", t.id`,
    [workspaceId],
  );
  return rows.rows.map((row) => ({
    id: row.id,
    date: row.date,
    accountName: row.accountName,
    payee: row.payee,
    rawDescription: row.rawDescription,
    originalAmountMinor: asSafeInteger(row.originalAmountMinor),
    originalCurrency: row.originalCurrency,
    reversed: row.reversed,
  }));
}

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const source =
    typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const bytes = new Uint8Array(source.byteLength);
  bytes.set(source);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function statementKey(workspaceId: string, batchId: string): string {
  return `imports/${workspaceId}/${batchId}`;
}

async function loadOwnedAccount(
  database: Pool,
  workspaceId: string,
  accountId: string,
): Promise<
  { id: string; currency: string; ledgerAccountId: string } | undefined
> {
  const account = await database.query<{
    id: string;
    currency: string;
    ledgerAccountId: string;
  }>(
    'SELECT id, currency, "ledgerAccountId" FROM "financial_account" WHERE id = $1 AND "workspaceId" = $2',
    [accountId, workspaceId],
  );
  return account.rows[0];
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

async function postedFingerprints(
  database: Pool,
  workspaceId: string,
  accountId: string,
): Promise<Set<string>> {
  const rows = await database.query<{ importFingerprint: string }>(
    'SELECT "importFingerprint" FROM "ledger_transaction" WHERE "workspaceId" = $1 AND "financialAccountId" = $2 AND "importFingerprint" IS NOT NULL',
    [workspaceId, accountId],
  );
  return new Set(rows.rows.map((row) => row.importFingerprint));
}

async function serializeBatch(
  database: Pool,
  userId: string,
  workspaceId: string,
  batchId: string,
) {
  const batch = await database.query<{
    id: string;
    financialAccountId: string;
    parser: string;
    status: string;
    warnings: string;
  }>(
    'SELECT id, "financialAccountId", parser, status, warnings FROM "import_batch" WHERE id = $1 AND "workspaceId" = $2',
    [batchId, workspaceId],
  );
  const row = batch.rows[0];
  if (!row) {
    return undefined;
  }
  const lines = await database.query<{
    id: string;
    sourceRow: number;
    rawDescription: string;
    postedOn: string;
    amountMinor: string | number;
    currency: string;
    fingerprint: string;
    skipped: boolean;
    duplicate: boolean;
    categoryId: string | null;
    merchantId: string | null;
  }>(
    `SELECT id, "sourceRow", "rawDescription", "postedOn"::text AS "postedOn",
            "amountMinor", currency, fingerprint, skipped, duplicate, "categoryId",
            "merchantId"
       FROM "import_line"
      WHERE "batchId" = $1 AND "workspaceId" = $2
      ORDER BY "sourceRow"`,
    [batchId, workspaceId],
  );
  return {
    id: row.id,
    accountId: row.financialAccountId,
    parser: row.parser,
    status: row.status,
    warnings: row.warnings ? row.warnings.split('\n').filter(Boolean) : [],
    lines: await Promise.all(
      lines.rows.map(async (line) => {
        const suggestion = await suggestForImportLine(
          database,
          userId,
          {
            description: line.rawDescription,
            amountMinor: asSafeInteger(line.amountMinor),
            accountId: row.financialAccountId,
            categoryId: line.categoryId,
          },
          workspaceId,
        );
        return {
          id: line.id,
          sourceRow: line.sourceRow,
          description: line.rawDescription,
          postedOn: line.postedOn.slice(0, 10),
          amountMinor: asSafeInteger(line.amountMinor),
          currency: line.currency,
          fingerprint: line.fingerprint,
          skipped: line.skipped,
          duplicate: line.duplicate,
          categoryId: line.categoryId,
          merchantId: line.merchantId,
          suggestedMerchantId: suggestion.suggestedMerchantId,
          suggestedCategoryId: suggestion.suggestedCategoryId,
        };
      }),
    ),
  };
}

function parseStatementPreview(
  parser: z.infer<typeof previewSchema>['parser'],
  contents: string,
  currency: string,
  mapping: CsvColumnMap | undefined,
): ParsedStatement {
  if (parser === 'csv') {
    if (!mapping) {
      throw new Error('CSV column map is incomplete');
    }
    return {
      lines: parseMappedCsv(contents, mapping, currency),
      warnings: [],
    };
  }
  if (parser === 'ofx' || parser === 'qfx') {
    return parseOfxStatement(contents);
  }
  if (parser === 'qif') {
    return { lines: parseQifStatement(contents, currency), warnings: [] };
  }
  if (parser === 'camt053') {
    return { lines: parseCamtStatement(contents), warnings: [] };
  }
  return { lines: parseMt940Statement(contents), warnings: [] };
}

export function registerImportRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    files: FileStore;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, files, requireEnrolledSession } = options;

  async function scoped(headers: Headers, userId: string, write = false) {
    return requireWorkspaceAccess(
      database,
      headers,
      userId,
      jsonError('not_found', 'Import is unavailable', 404),
      write,
    );
  }

  app.post('/api/import/spreadsheet', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
    const parsed = spreadsheetInspectSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    try {
      return c.json(
        await inspectSpreadsheet({
          parser: parsed.data.parser,
          contentsBase64: parsed.data.contentsBase64,
        }),
      );
    } catch {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
  });

  app.post('/api/import/preview', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
    const spreadsheet = spreadsheetPreviewSchema.safeParse(body);
    const text = previewSchema.safeParse(body);
    if (!spreadsheet.success && !text.success) {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    let accountId: string;
    if (spreadsheet.success) {
      accountId = spreadsheet.data.accountId;
    } else if (text.success) {
      accountId = text.data.accountId;
    } else {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
    const account = await loadOwnedAccount(database, workspaceId, accountId);
    if (!account) {
      return jsonError('not_found', 'Account not found', 404);
    }

    let lines: ParsedStatementLine[];
    let warnings: string[];
    let storedContents: string;
    let fileHash: string;
    let parser: string;
    try {
      if (spreadsheet.success) {
        const statement = await parseSpreadsheetPreview({
          parser: spreadsheet.data.parser,
          contentsBase64: spreadsheet.data.contentsBase64,
          mapping: spreadsheet.data.mapping as SpreadsheetColumnMap,
          worksheet: spreadsheet.data.worksheet,
          currency: account.currency,
        });
        lines = statement.lines;
        warnings = [];
        storedContents = spreadsheet.data.contentsBase64;
        fileHash = await sha256Hex(statement.bytes);
        parser = spreadsheet.data.parser;
      } else {
        if (!text.success) {
          throw new Error('Statement is invalid');
        }
        const statement = parseStatementPreview(
          text.data.parser,
          text.data.contents,
          account.currency,
          text.data.mapping,
        );
        lines = statement.lines;
        warnings = statement.warnings;
        storedContents = text.data.contents;
        fileHash = await sha256Hex(text.data.contents);
        parser = text.data.parser;
      }
      if (lines.some((line) => line.currency !== account.currency)) {
        throw new Error('Statement currency does not match the account');
      }
    } catch {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }

    const fingerprints = await postedFingerprints(
      database,
      workspaceId,
      account.id,
    );
    const batchId = crypto.randomUUID();
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO "import_batch"
          (id, "userId", "workspaceId", "financialAccountId", "fileHash", parser, status, warnings)
         VALUES ($1, $2, $3, $4, $5, $6, 'preview', $7)`,
        [
          batchId,
          userId,
          workspaceId,
          account.id,
          fileHash,
          parser,
          warnings.join('\n'),
        ],
      );
      for (const line of lines) {
        const fingerprint = await fingerprintImportLine({
          accountId: account.id,
          postedOn: line.postedOn,
          amountMinor: line.amountMinor,
          currency: line.currency,
          description: line.description,
        });
        await client.query(
          `INSERT INTO "import_line"
            (id, "batchId", "userId", "workspaceId", "sourceRow", "rawDescription", "postedOn",
             "amountMinor", currency, fingerprint, skipped, duplicate)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, $11)`,
          [
            crypto.randomUUID(),
            batchId,
            userId,
            workspaceId,
            line.sourceRow,
            line.description,
            line.postedOn,
            line.amountMinor,
            line.currency,
            fingerprint,
            fingerprints.has(fingerprint),
          ],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    await files.put(statementKey(workspaceId, batchId), storedContents);
    logInfo('import.preview', {
      batchId,
      parser,
      lineCount: lines.length,
    });
    const payload = await serializeBatch(
      database,
      userId,
      workspaceId,
      batchId,
    );
    if (!payload) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    return c.json(payload);
  });

  app.get('/api/import/batches/:id', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const payload = await serializeBatch(
      database,
      access.access.userId,
      access.access.workspaceId,
      c.req.param('id'),
    );
    if (!payload) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    return c.json(payload);
  });

  app.post('/api/import/batches/:id/commit', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      const text = await c.req.text();
      body = text ? JSON.parse(text) : {};
    } catch {
      return jsonError('invalid_import', 'Import commit is invalid', 400);
    }
    const parsed = commitSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_import', 'Import commit is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const batchId = c.req.param('id');
    const batch = await database.query<{
      id: string;
      financialAccountId: string;
      status: string;
    }>(
      'SELECT id, "financialAccountId", status FROM "import_batch" WHERE id = $1 AND "workspaceId" = $2',
      [batchId, workspaceId],
    );
    const preview = batch.rows[0];
    if (!preview) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    if (preview.status !== 'preview') {
      return jsonError('invalid_import', 'Import commit is invalid', 400);
    }

    const account = await loadOwnedAccount(
      database,
      workspaceId,
      preview.financialAccountId,
    );
    if (!account) {
      return jsonError('not_found', 'Account not found', 404);
    }

    await ensureSystemAccounts(database, userId, workspaceId);
    const lines = await database.query<{
      id: string;
      rawDescription: string;
      postedOn: string;
      amountMinor: string | number;
      currency: string;
      fingerprint: string;
      skipped: boolean;
      duplicate: boolean;
      categoryId: string | null;
      merchantId: string | null;
    }>(
      `SELECT id, "rawDescription", "postedOn"::text AS "postedOn", "amountMinor",
              currency, fingerprint, skipped, duplicate, "categoryId", "merchantId"
         FROM "import_line"
        WHERE "batchId" = $1 AND "workspaceId" = $2
        ORDER BY "sourceRow"`,
      [batchId, workspaceId],
    );
    if (lines.rows.some((line) => line.currency !== account.currency)) {
      return jsonError('invalid_import', 'Import commit is invalid', 400);
    }

    const skipIds = new Set(parsed.data.skipLineIds ?? []);
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query<{ status: string; expired: boolean }>(
        `SELECT status,
                "createdAt" < CURRENT_TIMESTAMP - interval '168 hours' AS expired
           FROM "import_batch"
          WHERE id = $1 AND "workspaceId" = $2
          FOR UPDATE`,
        [batchId, workspaceId],
      );
      if (locked.rows[0]?.status !== 'preview' || locked.rows[0].expired) {
        throw new Error('Import preview is unavailable');
      }
      const posted = await postedFingerprints(
        database,
        workspaceId,
        account.id,
      );
      for (const line of lines.rows) {
        const amountMinor = asSafeInteger(line.amountMinor);
        const skip = skipIds.has(line.id) || line.skipped;
        const duplicate = line.duplicate || posted.has(line.fingerprint);
        if (skip || duplicate) {
          await client.query(
            'UPDATE "import_line" SET skipped = $1, duplicate = $2 WHERE id = $3 AND "workspaceId" = $4',
            [skip || line.skipped, duplicate, line.id, workspaceId],
          );
          continue;
        }

        const kind = amountMinor > 0 ? 'income' : 'expense';
        const categoryAccountId = line.categoryId
          ? (
              await client.query<{ ledgerAccountId: string; kind: string }>(
                'SELECT "ledgerAccountId", kind FROM "category" WHERE id = $1 AND "workspaceId" = $2',
                [line.categoryId, workspaceId],
              )
            ).rows[0]
          : undefined;
        const systemAccountId = await loadSystemAccountId(
          database,
          workspaceId,
          kind === 'income' ? 'uncategorised_income' : 'uncategorised_expense',
        );
        const ledgerCategoryId =
          categoryAccountId && categoryAccountId.kind === kind
            ? categoryAccountId.ledgerAccountId
            : systemAccountId;
        if (!ledgerCategoryId) {
          throw new Error('Uncategorised account is missing');
        }

        const journal = buildIncomeExpenseJournal({
          date: line.postedOn.slice(0, 10),
          memo: line.rawDescription,
          kind,
          accountId: account.ledgerAccountId,
          categoryAccountId: ledgerCategoryId,
          amountMinor: Math.abs(amountMinor),
          currency: account.currency,
        });
        const persisted = await persistPostedJournal(client, {
          userId,
          workspaceId,
          journal,
          source: kind,
          transactions: [
            {
              financialAccountId: account.id,
              payee: line.rawDescription,
              notes: '',
              originalAmountMinor: Math.abs(amountMinor),
              originalCurrency: account.currency,
              categoryId:
                categoryAccountId && categoryAccountId.kind === kind
                  ? line.categoryId
                  : null,
              transferId: null,
              importBatchId: batchId,
              importFingerprint: line.fingerprint,
              rawDescription: line.rawDescription,
            },
          ],
        });
        await client.query(
          'UPDATE "import_line" SET "transactionId" = $1, skipped = false, duplicate = false WHERE id = $2 AND "workspaceId" = $3',
          [persisted.transactionIds[0], line.id, workspaceId],
        );
        if (line.merchantId && persisted.transactionIds[0]) {
          await client.query(
            `INSERT INTO "transaction_merchant" (id, "userId", "workspaceId", "transactionId", "merchantId")
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT ("transactionId") DO UPDATE SET "merchantId" = EXCLUDED."merchantId"`,
            [
              crypto.randomUUID(),
              userId,
              workspaceId,
              persisted.transactionIds[0],
              line.merchantId,
            ],
          );
        }
        posted.add(line.fingerprint);
      }
      await client.query(
        `UPDATE "import_batch" SET status = 'committed' WHERE id = $1 AND "workspaceId" = $2`,
        [batchId, workspaceId],
      );
      await client.query(
        'INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          crypto.randomUUID(),
          userId,
          workspaceId,
          userId,
          'import.commit',
          'import_batch',
          batchId,
        ],
      );
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return jsonError('invalid_import', 'Import commit is invalid', 400);
    } finally {
      client.release();
    }

    await files.delete(statementKey(workspaceId, batchId));
    logInfo('import.commit', { batchId, status: 'committed' });
    const payload = await serializeBatch(
      database,
      userId,
      workspaceId,
      batchId,
    );
    if (!payload) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    return c.json(payload);
  });

  app.post('/api/import/batches/:id/reverse', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const batchId = c.req.param('id');
    const batch = await database.query<{ id: string; status: string }>(
      'SELECT id, status FROM "import_batch" WHERE id = $1 AND "workspaceId" = $2',
      [batchId, workspaceId],
    );
    const committed = batch.rows[0];
    if (!committed) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    if (committed.status !== 'committed') {
      return jsonError('invalid_import', 'Import reverse is invalid', 400);
    }

    const posted = await database.query<{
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
      `SELECT id, "journalId", "financialAccountId", payee, notes,
              "originalAmountMinor", "originalCurrency", "categoryId", reversed
         FROM "ledger_transaction"
        WHERE "importBatchId" = $1 AND "workspaceId" = $2
        ORDER BY id`,
      [batchId, workspaceId],
    );

    const client = await database.connect();
    try {
      await client.query('BEGIN');
      for (const transaction of posted.rows) {
        if (transaction.reversed) {
          throw new Error('Imported transaction already reversed');
        }
        const journalRow = await client.query<{
          date: string;
          memo: string;
          status: string;
          reversedByJournalId: string | null;
        }>(
          'SELECT date::text AS date, memo, status, "reversedByJournalId" FROM "journal_entry" WHERE id = $1 AND "workspaceId" = $2',
          [transaction.journalId, workspaceId],
        );
        const sourceJournal = journalRow.rows[0];
        if (
          !sourceJournal ||
          sourceJournal.status !== 'posted' ||
          sourceJournal.reversedByJournalId
        ) {
          throw new Error('Imported journal cannot be reversed');
        }
        const postingRows = await client.query<{
          ledgerAccountId: string;
          direction: 'debit' | 'credit';
          amountMinor: string | number;
          currency: string;
        }>(
          'SELECT "ledgerAccountId", direction, "amountMinor", currency FROM posting WHERE "journalId" = $1',
          [transaction.journalId],
        );
        const reversing = reverseJournal(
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
          sourceJournal.date.slice(0, 10),
          `Reversal of ${sourceJournal.memo}`.trim(),
        );
        const persisted = await persistPostedJournal(client, {
          userId,
          workspaceId,
          journal: reversing,
          source: 'reversal',
          transactions: [
            {
              financialAccountId: transaction.financialAccountId,
              payee: transaction.payee,
              notes: transaction.notes,
              originalAmountMinor: asSafeInteger(
                transaction.originalAmountMinor,
              ),
              originalCurrency: transaction.originalCurrency,
              categoryId: transaction.categoryId,
              transferId: null,
            },
          ],
        });
        const linked = await client.query(
          'UPDATE "journal_entry" SET "reversedByJournalId" = $1 WHERE id = $2 AND "workspaceId" = $3 AND "reversedByJournalId" IS NULL',
          [persisted.journalId, transaction.journalId, workspaceId],
        );
        if (linked.rowCount !== 1) {
          throw new Error('Journal already reversed');
        }
        await client.query(
          'UPDATE "ledger_transaction" SET reversed = true WHERE id = $1 AND "workspaceId" = $2',
          [transaction.id, workspaceId],
        );
      }
      await client.query(
        `UPDATE "import_batch" SET status = 'reversed' WHERE id = $1 AND "workspaceId" = $2`,
        [batchId, workspaceId],
      );
      await client.query(
        'INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId") VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          crypto.randomUUID(),
          userId,
          workspaceId,
          userId,
          'import.reverse',
          'import_batch',
          batchId,
        ],
      );
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return jsonError('invalid_import', 'Import reverse is invalid', 400);
    } finally {
      client.release();
    }

    logInfo('import.reverse', { batchId, status: 'reversed' });
    const payload = await serializeBatch(
      database,
      userId,
      workspaceId,
      batchId,
    );
    if (!payload) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    return c.json(payload);
  });

  app.post('/api/import/batches/:id/discard', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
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
    const batchId = c.req.param('id');
    const batch = await database.query<{ status: string }>(
      'SELECT status FROM "import_batch" WHERE id = $1 AND "workspaceId" = $2',
      [batchId, workspaceId],
    );
    if (!batch.rows[0]) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    if (batch.rows[0].status !== 'preview') {
      return jsonError('invalid_import', 'Import discard is invalid', 400);
    }
    const discarded = await database.query(
      `UPDATE "import_batch" SET status = 'discarded'
        WHERE id = $1 AND "workspaceId" = $2 AND status = 'preview'`,
      [batchId, workspaceId],
    );
    if (discarded.rowCount !== 1) {
      return jsonError('invalid_import', 'Import discard is invalid', 400);
    }
    await files.delete(statementKey(workspaceId, batchId));
    const payload = await serializeBatch(
      database,
      access.access.userId,
      workspaceId,
      batchId,
    );
    if (!payload) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    return c.json(payload);
  });

  app.get('/api/export/transactions.json', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Export is unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    return c.json({
      transactions: await loadPostedTransactions(
        database,
        access.access.workspaceId,
      ),
    });
  });

  app.get('/api/export/transactions.csv', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Export is unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const transactions = await loadPostedTransactions(
      database,
      access.access.workspaceId,
    );
    const header =
      'id,date,accountName,payee,rawDescription,originalAmountMinor,originalCurrency,reversed';
    const lines = transactions.map((row) =>
      [
        csvCell(row.id),
        csvCell(row.date),
        csvCell(row.accountName),
        csvCell(row.payee),
        csvCell(row.rawDescription),
        String(row.originalAmountMinor),
        csvCell(row.originalCurrency),
        row.reversed ? 'true' : 'false',
      ].join(','),
    );
    return c.text([header, ...lines].join('\n'), 200, {
      'content-type': 'text/csv; charset=utf-8',
    });
  });

  app.post('/api/import/restore', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_import', 'Restore is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const existing = await database.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM "financial_account" WHERE "workspaceId" = $1',
      [workspaceId],
    );
    if (existing.rows[0]?.count !== '0') {
      return jsonError('invalid_import', 'Restore is invalid', 400);
    }

    const books = body as {
      ledgerAccounts?: Array<{
        id: string;
        name: string;
        type: string;
        system: boolean;
        systemKey: string | null;
        currency: string | null;
        archived: boolean;
      }>;
      financialAccounts?: Array<{
        id: string;
        name: string;
        kind: string;
        currency: string;
        ledgerAccountId: string;
        archived: boolean;
      }>;
      categories?: Array<{
        id: string;
        name: string;
        kind: string;
        parentId: string | null;
        ledgerAccountId: string;
        archived: boolean;
      }>;
      journals?: Array<{
        id: string;
        date: string;
        status: string;
        source: string;
        memo: string;
        fxBaseCurrency: string | null;
        fxQuoteCurrency: string | null;
        fxNumerator: number | null;
        fxDenominator: number | null;
        fxSource: string | null;
        fxEffectiveOn: string | null;
        reversedByJournalId: string | null;
      }>;
      postings?: Array<{
        journalId: string;
        ledgerAccountId: string;
        direction: string;
        amountMinor: number;
        currency: string;
      }>;
      transactions?: Array<{
        id: string;
        journalId: string;
        financialAccountId: string;
        payee: string;
        notes: string;
        originalAmountMinor: number;
        originalCurrency: string;
        categoryId: string | null;
        transferId: string | null;
        cleared: boolean;
        reversed: boolean;
      }>;
      transactionSplits?: Array<{
        transactionId: string;
        categoryId: string;
        amountMinor: number;
        currency: string;
      }>;
    };

    if (
      !Array.isArray(books.ledgerAccounts) ||
      !Array.isArray(books.financialAccounts) ||
      !Array.isArray(books.categories) ||
      !Array.isArray(books.journals) ||
      !Array.isArray(books.postings) ||
      !Array.isArray(books.transactions)
    ) {
      return jsonError('invalid_import', 'Restore is invalid', 400);
    }

    await ensureSystemAccounts(database, userId, workspaceId);
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const ledgerMap = new Map<string, string>();
      const currentSystem = await client.query<{
        id: string;
        systemKey: string;
      }>(
        'SELECT id, "systemKey" FROM "ledger_account" WHERE "workspaceId" = $1 AND system = true',
        [workspaceId],
      );
      const systemByKey = new Map(
        currentSystem.rows.map((row) => [row.systemKey, row.id]),
      );
      for (const account of books.ledgerAccounts) {
        if (account.system && account.systemKey) {
          const currentId = systemByKey.get(account.systemKey);
          if (!currentId) {
            throw new Error('System account is missing');
          }
          ledgerMap.set(account.id, currentId);
          continue;
        }
        const nextId = crypto.randomUUID();
        ledgerMap.set(account.id, nextId);
        await client.query(
          'INSERT INTO "ledger_account" (id, "userId", "workspaceId", name, type, system, "systemKey", currency, archived) VALUES ($1, $2, $3, $4, $5, false, $6, $7, $8)',
          [
            nextId,
            userId,
            workspaceId,
            account.name,
            account.type,
            account.systemKey,
            account.currency,
            account.archived,
          ],
        );
      }

      const financialMap = new Map<string, string>();
      for (const account of books.financialAccounts) {
        const ledgerAccountId = ledgerMap.get(account.ledgerAccountId);
        if (!ledgerAccountId) {
          throw new Error('Ledger account is missing');
        }
        const nextId = crypto.randomUUID();
        financialMap.set(account.id, nextId);
        await client.query(
          'INSERT INTO "financial_account" (id, "userId", "workspaceId", name, kind, currency, "ledgerAccountId", archived) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [
            nextId,
            userId,
            workspaceId,
            account.name,
            account.kind,
            account.currency,
            ledgerAccountId,
            account.archived,
          ],
        );
      }

      const categoryMap = new Map<string, string>();
      for (const category of books.categories) {
        categoryMap.set(category.id, crypto.randomUUID());
      }
      for (const category of books.categories) {
        const ledgerAccountId = ledgerMap.get(category.ledgerAccountId);
        const nextId = categoryMap.get(category.id);
        if (!ledgerAccountId || !nextId) {
          throw new Error('Category account is missing');
        }
        await client.query(
          'INSERT INTO "category" (id, "userId", "workspaceId", name, kind, "parentId", "ledgerAccountId", archived) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [
            nextId,
            userId,
            workspaceId,
            category.name,
            category.kind,
            category.parentId
              ? (categoryMap.get(category.parentId) ?? null)
              : null,
            ledgerAccountId,
            category.archived,
          ],
        );
      }

      const journalMap = new Map<string, string>();
      for (const journal of books.journals) {
        const nextId = crypto.randomUUID();
        journalMap.set(journal.id, nextId);
        await client.query(
          `INSERT INTO "journal_entry"
            (id, "userId", "workspaceId", date, status, source, memo, "fxBaseCurrency", "fxQuoteCurrency",
             "fxNumerator", "fxDenominator", "fxSource", "fxEffectiveOn")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            nextId,
            userId,
            workspaceId,
            journal.date,
            journal.status,
            journal.source,
            journal.memo,
            journal.fxBaseCurrency,
            journal.fxQuoteCurrency,
            journal.fxNumerator,
            journal.fxDenominator,
            journal.fxSource,
            journal.fxEffectiveOn,
          ],
        );
      }
      for (const journal of books.journals) {
        if (!journal.reversedByJournalId) {
          continue;
        }
        await client.query(
          'UPDATE "journal_entry" SET "reversedByJournalId" = $1 WHERE id = $2 AND "workspaceId" = $3',
          [
            journalMap.get(journal.reversedByJournalId),
            journalMap.get(journal.id),
            workspaceId,
          ],
        );
      }

      for (const posting of books.postings) {
        const journalId = journalMap.get(posting.journalId);
        const ledgerAccountId = ledgerMap.get(posting.ledgerAccountId);
        if (!journalId || !ledgerAccountId) {
          throw new Error('Posting account is missing');
        }
        await client.query(
          'INSERT INTO "posting" (id, "journalId", "ledgerAccountId", direction, "amountMinor", currency) VALUES ($1, $2, $3, $4, $5, $6)',
          [
            crypto.randomUUID(),
            journalId,
            ledgerAccountId,
            posting.direction,
            posting.amountMinor,
            posting.currency,
          ],
        );
      }

      const transactionMap = new Map<string, string>();
      for (const transaction of books.transactions) {
        const journalId = journalMap.get(transaction.journalId);
        const financialAccountId = financialMap.get(
          transaction.financialAccountId,
        );
        if (!journalId || !financialAccountId) {
          throw new Error('Transaction account is missing');
        }
        const nextId = crypto.randomUUID();
        transactionMap.set(transaction.id, nextId);
        await client.query(
          `INSERT INTO "ledger_transaction"
            (id, "userId", "workspaceId", "journalId", "financialAccountId", payee, notes,
             "originalAmountMinor", "originalCurrency", "categoryId", "transferId",
             cleared, reversed)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            nextId,
            userId,
            workspaceId,
            journalId,
            financialAccountId,
            transaction.payee,
            transaction.notes,
            transaction.originalAmountMinor,
            transaction.originalCurrency,
            transaction.categoryId
              ? (categoryMap.get(transaction.categoryId) ?? null)
              : null,
            transaction.transferId,
            transaction.cleared,
            transaction.reversed,
          ],
        );
      }

      for (const split of books.transactionSplits ?? []) {
        const transactionId = transactionMap.get(split.transactionId);
        const categoryId = categoryMap.get(split.categoryId);
        if (!transactionId || !categoryId) {
          throw new Error('Split category is missing');
        }
        await client.query(
          'INSERT INTO "ledger_transaction_split" (id, "transactionId", "categoryId", "amountMinor", currency) VALUES ($1, $2, $3, $4, $5)',
          [
            crypto.randomUUID(),
            transactionId,
            categoryId,
            split.amountMinor,
            split.currency,
          ],
        );
      }

      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return jsonError('invalid_import', 'Restore is invalid', 400);
    } finally {
      client.release();
    }

    logInfo('import.restore', { restored: true });
    return c.json({ ok: true as const });
  });
}
