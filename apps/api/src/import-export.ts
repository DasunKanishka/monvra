import {
  fingerprintImportLine,
  parseMappedCsv,
  type CsvColumnMap,
  type ParsedStatementLine,
} from '@monvra/domain';
import type { FileStore } from '@monvra/infra-files';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { logInfo } from './log.js';

const MAX_STATEMENT_CHARS = 512_000;

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const csvPreviewSchema = z.object({
  accountId: z.string().min(1).max(128),
  parser: z.literal('csv'),
  contents: z.string().min(1).max(MAX_STATEMENT_CHARS),
  mapping: z.object({
    date: z.string().min(1).max(128),
    amount: z.string().min(1).max(128),
    description: z.string().min(1).max(128),
  }),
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
  };
}

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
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

function statementKey(userId: string, batchId: string): string {
  return `imports/${userId}/${batchId}`;
}

async function loadOwnedAccount(
  database: Pool,
  userId: string,
  accountId: string,
): Promise<{ id: string; currency: string } | undefined> {
  const account = await database.query<{ id: string; currency: string }>(
    'SELECT id, currency FROM "financial_account" WHERE id = $1 AND "userId" = $2',
    [accountId, userId],
  );
  return account.rows[0];
}

async function postedFingerprints(
  database: Pool,
  userId: string,
  accountId: string,
): Promise<Set<string>> {
  const rows = await database.query<{ importFingerprint: string }>(
    'SELECT "importFingerprint" FROM "ledger_transaction" WHERE "userId" = $1 AND "financialAccountId" = $2 AND "importFingerprint" IS NOT NULL',
    [userId, accountId],
  );
  return new Set(rows.rows.map((row) => row.importFingerprint));
}

async function serializeBatch(database: Pool, userId: string, batchId: string) {
  const batch = await database.query<{
    id: string;
    financialAccountId: string;
    parser: string;
    status: string;
    warnings: string;
  }>(
    'SELECT id, "financialAccountId", parser, status, warnings FROM "import_batch" WHERE id = $1 AND "userId" = $2',
    [batchId, userId],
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
  }>(
    `SELECT id, "sourceRow", "rawDescription", "postedOn"::text AS "postedOn",
            "amountMinor", currency, fingerprint, skipped, duplicate, "categoryId"
       FROM "import_line"
      WHERE "batchId" = $1 AND "userId" = $2
      ORDER BY "sourceRow"`,
    [batchId, userId],
  );
  return {
    id: row.id,
    accountId: row.financialAccountId,
    parser: row.parser,
    status: row.status,
    warnings: row.warnings ? row.warnings.split('\n').filter(Boolean) : [],
    lines: lines.rows.map((line) => ({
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
    })),
  };
}

async function parseCsvPreview(
  contents: string,
  mapping: CsvColumnMap,
  currency: string,
): Promise<ParsedStatementLine[]> {
  return parseMappedCsv(contents, mapping, currency);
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
    const parsed = csvPreviewSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Import is unavailable', 404);
    }

    const userId = result.session.user.id;
    const account = await loadOwnedAccount(
      database,
      userId,
      parsed.data.accountId,
    );
    if (!account) {
      return jsonError('not_found', 'Account not found', 404);
    }

    let lines: ParsedStatementLine[];
    try {
      lines = await parseCsvPreview(
        parsed.data.contents,
        parsed.data.mapping,
        account.currency,
      );
    } catch {
      return jsonError('invalid_import', 'Statement is invalid', 400);
    }

    const fingerprints = await postedFingerprints(database, userId, account.id);
    const batchId = crypto.randomUUID();
    const fileHash = await sha256Hex(parsed.data.contents);
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO "import_batch"
          (id, "userId", "financialAccountId", "fileHash", parser, status, warnings)
         VALUES ($1, $2, $3, $4, $5, 'preview', '')`,
        [batchId, userId, account.id, fileHash, parsed.data.parser],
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
            (id, "batchId", "userId", "sourceRow", "rawDescription", "postedOn",
             "amountMinor", currency, fingerprint, skipped, duplicate)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10)`,
          [
            crypto.randomUUID(),
            batchId,
            userId,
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

    await files.put(statementKey(userId, batchId), parsed.data.contents);
    logInfo('import.preview', {
      batchId,
      parser: parsed.data.parser,
      lineCount: lines.length,
    });
    const payload = await serializeBatch(database, userId, batchId);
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
    const payload = await serializeBatch(
      database,
      result.session.user.id,
      c.req.param('id'),
    );
    if (!payload) {
      return jsonError('not_found', 'Import batch not found', 404);
    }
    return c.json(payload);
  });
}
