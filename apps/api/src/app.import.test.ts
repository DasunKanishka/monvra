import { createHmac } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const secret = 'test-only-better-auth-secret-value';
const origin = 'http://127.0.0.1:5173';
const password = 'correct-horse-battery';
const pool = new Pool({ connectionString: databaseUrl });

beforeAll(async () => {
  await migratePostgres(pool);
  await pool.query('DELETE FROM "rateLimit"');
});

afterAll(async () => {
  await pool.end();
});

function createMemoryFiles() {
  const files = new Map<string, string>();
  return {
    files,
    store: {
      async put(key: string, contents: string) {
        files.set(key, contents);
      },
      async get(key: string) {
        const value = files.get(key);
        if (value === undefined) {
          throw new Error('File not found');
        }
        return value;
      },
      async delete(key: string) {
        files.delete(key);
      },
    },
  };
}

function createTestApp(files?: ReturnType<typeof createMemoryFiles>['store']) {
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    secureCookies: false,
    rateLimit: false,
  });
  return createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
    ...(files ? { files } : {}),
  });
}

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';', 1)[0])
    .filter((cookie): cookie is string => {
      if (!cookie) {
        return false;
      }
      const value = cookie.split('=', 2)[1];
      return Boolean(value);
    })
    .join('; ');
}

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.replace(/=+$/g, '').toUpperCase();
  let bits = '';
  for (const character of cleaned) {
    const value = alphabet.indexOf(character);
    if (value === -1) {
      throw new Error('Invalid base32 secret');
    }
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes = bits.match(/.{8}/g)?.map((chunk) => Number.parseInt(chunk, 2));
  return Buffer.from(bytes ?? []);
}

function totpCode(secretBase32: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', decodeBase32(secretBase32))
    .update(buffer)
    .digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

async function enrolledCookies(
  app: ReturnType<typeof createTestApp>,
  email: string,
): Promise<string> {
  const registered = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      email,
      password,
    }),
  });
  expect(registered.status).toBe(200);
  const cookies = cookieHeader(registered);
  const enabled = await app.request('/api/auth/two-factor/enable', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ password, method: 'totp' }),
  });
  expect(enabled.status).toBe(200);
  const enrollment = (await enabled.json()) as { totpURI?: string };
  const secretMatch = enrollment.totpURI?.match(/secret=([^&]+)/i);
  expect(secretMatch?.[1]).toBeTruthy();
  const verified = await app.request('/api/auth/two-factor/verify-totp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(enabled) || cookies,
    },
    body: JSON.stringify({ code: totpCode(secretMatch![1]!) }),
  });
  expect(verified.status).toBe(200);
  return cookieHeader(verified) || cookies;
}

async function createCashAccount(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<{ id: string }> {
  const created = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Cash tin',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  expect(created.status).toBe(200);
  return (await created.json()) as { id: string };
}

const csv = 'Date,Amount,Description\n2026-12-23,-25.00,Market\n';
const mapping = {
  date: 'Date',
  amount: 'Amount',
  description: 'Description',
};

test('unauthenticated import preview fails closed', async () => {
  const app = createTestApp();
  const preview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      accountId: 'missing',
      parser: 'csv',
      contents: csv,
      mapping,
    }),
  });
  expect(preview.status).toBe(401);
});

test('password-only sessions cannot preview a statement', async () => {
  const app = createTestApp();
  const registered = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      email: `import-totp-${Date.now()}@example.com`,
      password,
    }),
  });
  const preview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(registered),
    },
    body: JSON.stringify({
      accountId: 'missing',
      parser: 'csv',
      contents: csv,
      mapping,
    }),
  });
  expect(preview.status).toBe(403);
});

test('an enrolled user can preview a mapped CSV without changing the derived balance', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-preview-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);

  const preview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      accountId: account.id,
      parser: 'csv',
      contents: csv,
      mapping,
    }),
  });
  expect(preview.status).toBe(200);
  const payload = (await preview.json()) as {
    id: string;
    status: string;
    lines: Array<{ description: string; amountMinor: number }>;
  };
  expect(payload.status).toBe('preview');
  expect(payload.lines).toEqual([
    expect.objectContaining({
      description: 'Market',
      amountMinor: -2500,
    }),
  ]);

  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const listed = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(listed.accounts[0]?.balanceMinor).toBe(0);

  const other = await enrolledCookies(
    app,
    `import-other-${Date.now()}@example.com`,
  );
  const stolen = await app.request(`/api/import/batches/${payload.id}`, {
    headers: { origin, cookie: other },
  });
  expect(stolen.status).toBe(404);
});

async function previewCsv(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  accountId: string,
  contents: string,
) {
  const preview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      accountId,
      parser: 'csv',
      contents,
      mapping,
    }),
  });
  expect(preview.status).toBe(200);
  return (await preview.json()) as {
    id: string;
    status: string;
    lines: Array<{
      id: string;
      description: string;
      amountMinor: number;
      skipped: boolean;
      duplicate: boolean;
    }>;
  };
}

async function derivedBalance(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<number> {
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const listed = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  return listed.accounts[0]?.balanceMinor ?? 0;
}

test('commit posts unskipped lines and a skipped line does not change the balance', async () => {
  const app = createTestApp();
  const email = `import-commit-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(
    app,
    cookies,
    account.id,
    'Date,Amount,Description\n2026-12-23,-25.00,Market\n2026-12-23,-10.00,Bus\n',
  );
  const bus = preview.lines.find((line) => line.description === 'Bus');
  expect(bus?.id).toBeTruthy();

  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ skipLineIds: [bus!.id] }),
    },
  );
  expect(committed.status).toBe(200);
  const payload = (await committed.json()) as {
    status: string;
    lines: Array<{ description: string; skipped: boolean }>;
  };
  expect(payload.status).toBe('committed');
  expect(
    payload.lines.find((line) => line.description === 'Bus')?.skipped,
  ).toBe(true);
  expect(await derivedBalance(app, cookies)).toBe(-2500);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const posted = await pool.query<{
    rawDescription: string;
    originalAmountMinor: string;
    originalCurrency: string;
    importFingerprint: string | null;
  }>(
    `SELECT "rawDescription", "originalAmountMinor", "originalCurrency", "importFingerprint"
       FROM "ledger_transaction" WHERE "userId" = $1`,
    [user.rows[0]?.id],
  );
  expect(posted.rows).toHaveLength(1);
  expect(posted.rows[0]).toEqual(
    expect.objectContaining({
      rawDescription: 'Market',
      originalAmountMinor: '2500',
      originalCurrency: 'LKR',
    }),
  );
  expect(posted.rows[0]?.importFingerprint).toBeTruthy();

  const uncategorised = await pool.query<{ systemKey: string | null }>(
    `SELECT la."systemKey"
       FROM posting p
       JOIN ledger_account la ON la.id = p."ledgerAccountId"
       JOIN journal_entry j ON j.id = p."journalId"
      WHERE j."userId" = $1`,
    [user.rows[0]?.id],
  );
  expect(uncategorised.rows.map((row) => row.systemKey)).toContain(
    'uncategorised_expense',
  );
});

test('re-importing a matching fingerprint skips the duplicate and leaves the balance unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-dedupe-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const first = await previewCsv(app, cookies, account.id, csv);
  const committed = await app.request(
    `/api/import/batches/${first.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);
  expect(await derivedBalance(app, cookies)).toBe(-2500);

  const second = await previewCsv(app, cookies, account.id, csv);
  expect(second.lines[0]?.duplicate).toBe(true);
  const recommit = await app.request(
    `/api/import/batches/${second.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(recommit.status).toBe(200);
  expect(await derivedBalance(app, cookies)).toBe(-2500);
});

test('a failed import commit leaves no partial journal, and a currency mismatch fails closed', async () => {
  const app = createTestApp();
  const email = `import-rollback-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(
    app,
    cookies,
    account.id,
    'Date,Amount,Description\n2026-12-23,-25.00,Market\n2026-12-22,100.00,Pay\n',
  );

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = user.rows[0]?.id;
  expect(userId).toBeTruthy();
  const otherCookies = await enrolledCookies(
    app,
    `import-rollback-other-${Date.now()}@example.com`,
  );
  const otherAccount = await createCashAccount(app, otherCookies);

  await pool.query(`
    CREATE OR REPLACE FUNCTION fail_import_posting_insert() RETURNS trigger AS $$
    DECLARE
      owner_id text;
    BEGIN
      SELECT "userId" INTO owner_id FROM journal_entry WHERE id = NEW."journalId";
      IF owner_id = TG_ARGV[0] THEN
        RAISE EXCEPTION 'forced import posting failure';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await pool.query(
    'DROP TRIGGER IF EXISTS fail_import_posting_insert ON posting',
  );
  await pool.query(
    `CREATE TRIGGER fail_import_posting_insert
     BEFORE INSERT ON posting
     FOR EACH ROW
     EXECUTE FUNCTION fail_import_posting_insert('${userId!.replaceAll("'", "''")}')`,
  );

  let failedStatus: number | undefined;
  try {
    const otherPosted = await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: otherCookies,
      },
      body: JSON.stringify({
        date: '2026-12-23',
        kind: 'expense',
        accountId: otherAccount.id,
        amountMinor: 1000,
        currency: 'LKR',
      }),
    });
    expect(otherPosted.status).toBe(200);

    const failed = await app.request(
      `/api/import/batches/${preview.id}/commit`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: cookies,
        },
        body: JSON.stringify({}),
      },
    );
    failedStatus = failed.status;
  } finally {
    await pool.query(
      'DROP TRIGGER IF EXISTS fail_import_posting_insert ON posting',
    );
    await pool.query('DROP FUNCTION IF EXISTS fail_import_posting_insert()');
  }
  expect(failedStatus).toBeGreaterThanOrEqual(400);
  expect(await derivedBalance(app, cookies)).toBe(0);

  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM journal_entry WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  const postings = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM posting p
       JOIN journal_entry j ON j.id = p."journalId"
      WHERE j."userId" = $1`,
    [user.rows[0]?.id],
  );
  expect(journals.rows[0]?.count).toBe('0');
  expect(postings.rows[0]?.count).toBe('0');

  const mismatch = await previewCsv(app, cookies, account.id, csv);
  await pool.query(
    `UPDATE "import_line" SET currency = 'USD' WHERE "batchId" = $1`,
    [mismatch.id],
  );
  const mismatched = await app.request(
    `/api/import/batches/${mismatch.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(mismatched.status).toBe(400);
  expect(await derivedBalance(app, cookies)).toBe(0);
});

test('reversing a committed batch restores the previous derived balance and keeps posted history', async () => {
  const app = createTestApp();
  const email = `import-reverse-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(app, cookies, account.id, csv);
  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);
  expect(await derivedBalance(app, cookies)).toBe(-2500);

  const reversed = await app.request(
    `/api/import/batches/${preview.id}/reverse`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(reversed.status).toBe(200);
  expect(((await reversed.json()) as { status: string }).status).toBe(
    'reversed',
  );
  expect(await derivedBalance(app, cookies)).toBe(0);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const history = await pool.query<{
    status: string;
    reversed: boolean;
    reversedByJournalId: string | null;
  }>(
    `SELECT j.status, t.reversed, j."reversedByJournalId"
       FROM ledger_transaction t
       JOIN journal_entry j ON j.id = t."journalId"
      WHERE t."userId" = $1 AND t."importBatchId" = $2`,
    [user.rows[0]?.id, preview.id],
  );
  expect(history.rows).toHaveLength(1);
  expect(history.rows[0]?.reversed).toBe(true);
  expect(history.rows[0]?.reversedByJournalId).toBeTruthy();

  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM journal_entry WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  expect(journals.rows[0]?.count).toBe('2');
});

test('another user cannot reverse a committed import batch', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-reverse-owner-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(app, cookies, account.id, csv);
  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);

  const other = await enrolledCookies(
    app,
    `import-reverse-other-${Date.now()}@example.com`,
  );
  const stolen = await app.request(
    `/api/import/batches/${preview.id}/reverse`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: other,
      },
      body: JSON.stringify({}),
    },
  );
  expect(stolen.status).toBe(404);
  expect(await derivedBalance(app, cookies)).toBe(-2500);
});

test('CSV and JSON downloads contain only that user’s posted transactions', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-download-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(app, cookies, account.id, csv);
  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);

  const json = await app.request('/api/export/transactions.json', {
    headers: { origin, cookie: cookies },
  });
  expect(json.status).toBe(200);
  const payload = (await json.json()) as {
    transactions: Array<{ rawDescription: string; payee: string }>;
  };
  expect(payload.transactions).toEqual([
    expect.objectContaining({ rawDescription: 'Market' }),
  ]);

  const csvDownload = await app.request('/api/export/transactions.csv', {
    headers: { origin, cookie: cookies },
  });
  expect(csvDownload.status).toBe(200);
  const csvBody = await csvDownload.text();
  expect(csvBody).toContain('Market');
  expect(csvBody).toContain('2500');

  const other = await enrolledCookies(
    app,
    `import-download-other-${Date.now()}@example.com`,
  );
  const stolenJson = await app.request('/api/export/transactions.json', {
    headers: { origin, cookie: other },
  });
  expect(stolenJson.status).toBe(200);
  expect(
    ((await stolenJson.json()) as { transactions: unknown[] }).transactions,
  ).toEqual([]);
  const stolenCsv = await app.request('/api/export/transactions.csv', {
    headers: { origin, cookie: other },
  });
  expect(await stolenCsv.text()).not.toContain('Market');
});

test('account export includes import batches and deletion removes those records', async () => {
  const app = createTestApp();
  const email = `import-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(app, cookies, account.id, csv);
  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    importBatches?: Array<{ id: string; status: string }>;
  };
  expect(payload.importBatches).toEqual([
    expect.objectContaining({ id: preview.id, status: 'committed' }),
  ]);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = user.rows[0]?.id;
  const deleted = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ password }),
  });
  expect(deleted.status).toBe(200);
  const remaining = await pool.query<{ count: string }>(
    `SELECT (
        (SELECT count(*) FROM import_batch WHERE "userId" = $1) +
        (SELECT count(*) FROM import_line WHERE "userId" = $1)
      )::text AS count`,
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
});

test('raw statement files are deleted after commit or discard, and commit and reverse write audit events', async () => {
  const memory = createMemoryFiles();
  const app = createTestApp(memory.store);
  const email = `import-files-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const preview = await previewCsv(app, cookies, account.id, csv);
  expect(memory.files.size).toBe(1);

  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);
  expect(memory.files.size).toBe(0);

  const reversed = await app.request(
    `/api/import/batches/${preview.id}/reverse`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(reversed.status).toBe(200);

  const discardedPreview = await previewCsv(app, cookies, account.id, csv);
  expect(memory.files.size).toBe(1);
  const discarded = await app.request(
    `/api/import/batches/${discardedPreview.id}/discard`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(discarded.status).toBe(200);
  expect(memory.files.size).toBe(0);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const audit = await pool.query<{ action: string }>(
    'SELECT action FROM "audit_event" WHERE "userId" = $1 ORDER BY "createdAt", id',
    [user.rows[0]?.id],
  );
  expect(audit.rows.map((row) => row.action)).toEqual(
    expect.arrayContaining(['import.commit', 'import.reverse']),
  );
});

test('restore into an empty owner workspace recreates exported accounts and derived balances', async () => {
  const app = createTestApp();
  const sourceCookies = await enrolledCookies(
    app,
    `import-restore-source-${Date.now()}@example.com`,
  );
  const sourceAccount = await createCashAccount(app, sourceCookies);
  const preview = await previewCsv(app, sourceCookies, sourceAccount.id, csv);
  const committed = await app.request(
    `/api/import/batches/${preview.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: sourceCookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);
  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: sourceCookies },
  });
  expect(exported.status).toBe(200);
  const books = await exported.json();

  const targetCookies = await enrolledCookies(
    app,
    `import-restore-target-${Date.now()}@example.com`,
  );
  const restored = await app.request('/api/import/restore', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: targetCookies,
    },
    body: JSON.stringify(books),
  });
  expect(restored.status).toBe(200);
  expect(await derivedBalance(app, targetCookies)).toBe(-2500);

  const sourceStill = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: sourceCookies },
  });
  const sourceListed = (await sourceStill.json()) as {
    accounts: Array<{ id: string; balanceMinor: number }>;
  };
  expect(sourceListed.accounts[0]?.id).toBe(sourceAccount.id);
  expect(sourceListed.accounts[0]?.balanceMinor).toBe(-2500);
});

test('restore is rejected when the owner already has a financial account', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-restore-nonempty-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  const books = await exported.json();
  const restored = await app.request('/api/import/restore', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(books),
  });
  expect(restored.status).toBe(400);
  const listed = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const payload = (await listed.json()) as {
    accounts: Array<{ id: string; balanceMinor: number }>;
  };
  expect(payload.accounts).toHaveLength(1);
  expect(payload.accounts[0]?.id).toBe(account.id);
  expect(payload.accounts[0]?.balanceMinor).toBe(0);
});

const ofx = `OFXHEADER:100
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>LKR
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261223
<TRNAMT>-25.00
<FITID>1001
<NAME>Market
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;

const qif = `!Type:Bank
D2026-12-23
T-25.00
PMarket
^
`;

const camt = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <Stmt>
      <Ntry>
        <Amt Ccy="LKR">25.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><Dt>2026-12-23</Dt></BookgDt>
        <NtryDtls>
          <TxDtls>
            <RmtInf><Ustrd>Market</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>
`;

const mt940 = `:20:START
:25:123456
:28C:1/1
:60F:C261223LKR0,00
:61:2612231223D25,00NMSCNONREF
:86:Market
:62F:C261223LKR-25,00
`;

async function previewStatement(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  body: Record<string, unknown>,
) {
  return app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(body),
  });
}

test('an enrolled user can preview OFX, QFX, QIF, CAMT.053, and MT940 without changing balances', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-parsers-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const cases = [
    { parser: 'ofx', contents: ofx },
    {
      parser: 'qfx',
      contents: ofx.replace('<NAME>Market', '<NAME>Market\n<INTU.BID>12345'),
      warnings: ['Unread QFX extension: INTU.BID'],
    },
    { parser: 'qif', contents: qif },
    { parser: 'camt053', contents: camt },
    { parser: 'mt940', contents: mt940 },
  ] as const;

  for (const item of cases) {
    const preview = await previewStatement(app, cookies, {
      accountId: account.id,
      parser: item.parser,
      contents: item.contents,
    });
    expect(preview.status).toBe(200);
    const payload = (await preview.json()) as {
      status: string;
      warnings: string[];
      lines: Array<{ description: string; amountMinor: number }>;
    };
    expect(payload.status).toBe('preview');
    expect(payload.lines[0]).toEqual(
      expect.objectContaining({
        description: 'Market',
        amountMinor: -2500,
      }),
    );
    if ('warnings' in item) {
      expect(payload.warnings).toEqual(item.warnings);
    }
  }

  expect(await derivedBalance(app, cookies)).toBe(0);
});

test('an unreadable required statement field fails closed and posts nothing', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-broken-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const preview = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'ofx',
    contents: ofx.replace('<TRNAMT>-25.00\n', ''),
  });
  expect(preview.status).toBe(400);
  expect(await preview.json()).toEqual({
    error: {
      code: 'invalid_import',
      message: 'Statement is invalid',
    },
  });
  expect(await derivedBalance(app, cookies)).toBe(0);
});

async function syntheticXlsx(options?: {
  worksheet?: string;
  extraSheet?: string;
  date?: string | number | Date;
  amount?: string | number;
  description?: string;
  formulaWithoutCache?: boolean;
}): Promise<string> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  if (options?.extraSheet) {
    workbook.addWorksheet(options.extraSheet);
  }
  const sheet = workbook.addWorksheet(options?.worksheet ?? 'Statement');
  sheet.addRow(['Date', 'Amount', 'Description']);
  if (options?.formulaWithoutCache) {
    sheet.getCell('A2').value = options.date ?? '2026-12-23';
    sheet.getCell('B2').value = { formula: '1+1' };
    sheet.getCell('C2').value = options.description ?? 'Market';
  } else {
    sheet.addRow([
      options?.date ?? '2026-12-23',
      options?.amount ?? '-25.00',
      options?.description ?? 'Market',
    ]);
  }
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return buffer.toString('base64');
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function storedZip(files: Record<string, Buffer>): Buffer {
  const chunks: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    chunks.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  const count = Object.keys(files).length;
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, centralDir, end]);
}

test('an enrolled user can inspect and preview a mapped LKR XLSX without changing the derived balance', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-xlsx-preview-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const contentsBase64 = await syntheticXlsx({ extraSheet: 'Notes' });

  const inspect = await app.request('/api/import/spreadsheet', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      parser: 'xlsx',
      contentsBase64,
    }),
  });
  expect(inspect.status).toBe(200);
  expect(await inspect.json()).toEqual({
    sheets: [
      { name: 'Notes', headers: [] },
      { name: 'Statement', headers: ['Date', 'Amount', 'Description'] },
    ],
  });

  const preview = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64,
    worksheet: 'Statement',
    mapping,
  });
  expect(preview.status).toBe(200);
  const payload = (await preview.json()) as {
    status: string;
    parser: string;
    lines: Array<{
      description: string;
      amountMinor: number;
      postedOn: string;
    }>;
  };
  expect(payload.status).toBe('preview');
  expect(payload.parser).toBe('xlsx');
  expect(payload.lines).toEqual([
    expect.objectContaining({
      description: 'Market',
      amountMinor: -2500,
      postedOn: '2026-12-23',
    }),
  ]);
  expect(await derivedBalance(app, cookies)).toBe(0);
});

test('an encrypted, macro-bearing, oversized, or XLS workbook fails closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-xlsx-closed-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const valid = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64: await syntheticXlsx(),
    mapping,
  });
  expect(valid.status).toBe(200);
  const encrypted = Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.alloc(64),
  ]).toString('base64');
  const oversized = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.alloc(512 * 1024),
  ]).toString('base64');
  const macro = storedZip({
    '[Content_Types].xml': Buffer.from(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    ),
    'xl/vbaProject.bin': Buffer.from('macro'),
  }).toString('base64');
  const xlsx = await syntheticXlsx();

  for (const body of [
    {
      accountId: account.id,
      parser: 'xlsx',
      contentsBase64: encrypted,
      mapping,
    },
    {
      accountId: account.id,
      parser: 'xlsx',
      contentsBase64: oversized,
      mapping,
    },
    {
      accountId: account.id,
      parser: 'xlsx',
      contentsBase64: macro,
      mapping,
    },
    {
      accountId: account.id,
      parser: 'xls',
      contentsBase64: xlsx,
      mapping,
    },
  ]) {
    const preview = await previewStatement(app, cookies, body);
    expect(preview.status).toBe(400);
  }
  expect(await derivedBalance(app, cookies)).toBe(0);
});

test('a spreadsheet formula without a cached value fails closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `import-xlsx-formula-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const valid = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64: await syntheticXlsx(),
    mapping,
  });
  expect(valid.status).toBe(200);
  const preview = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64: await syntheticXlsx({ formulaWithoutCache: true }),
    mapping,
  });
  expect(preview.status).toBe(400);
  expect(await derivedBalance(app, cookies)).toBe(0);
});

test('spreadsheet commit posts an LKR expense, reverse restores the balance, and re-import skips duplicates', async () => {
  const memory = createMemoryFiles();
  const app = createTestApp(memory.store);
  const cookies = await enrolledCookies(
    app,
    `import-xlsx-commit-${Date.now()}@example.com`,
  );
  const account = await createCashAccount(app, cookies);
  const contentsBase64 = await syntheticXlsx();
  const preview = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64,
    mapping,
  });
  expect(preview.status).toBe(200);
  const batch = (await preview.json()) as { id: string };
  expect(memory.files.size).toBe(1);
  expect([...memory.files.values()][0]).toBe(contentsBase64);
  expect(await derivedBalance(app, cookies)).toBe(0);

  const committed = await app.request(
    `/api/import/batches/${batch.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(committed.status).toBe(200);
  expect(await derivedBalance(app, cookies)).toBe(-2500);
  expect(memory.files.size).toBe(0);

  const duplicate = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64,
    mapping,
  });
  expect(duplicate.status).toBe(200);
  const duplicateBatch = (await duplicate.json()) as {
    id: string;
    lines: Array<{ duplicate: boolean }>;
  };
  expect(duplicateBatch.lines[0]?.duplicate).toBe(true);
  const duplicateCommit = await app.request(
    `/api/import/batches/${duplicateBatch.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(duplicateCommit.status).toBe(200);
  expect(await derivedBalance(app, cookies)).toBe(-2500);

  const reversed = await app.request(
    `/api/import/batches/${batch.id}/reverse`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(reversed.status).toBe(200);
  expect(await derivedBalance(app, cookies)).toBe(0);

  const discardedPreview = await previewStatement(app, cookies, {
    accountId: account.id,
    parser: 'xlsx',
    contentsBase64: await syntheticXlsx({ description: 'Tea' }),
    mapping,
  });
  expect(discardedPreview.status).toBe(200);
  const discardedBatch = (await discardedPreview.json()) as { id: string };
  expect(memory.files.size).toBe(1);
  const discarded = await app.request(
    `/api/import/batches/${discardedBatch.id}/discard`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({}),
    },
  );
  expect(discarded.status).toBe(200);
  expect(memory.files.size).toBe(0);
});

test('spreadsheet import stays behind enrollment, viewer, and personal-workspace gates', async () => {
  const app = createTestApp();
  const contentsBase64 = await syntheticXlsx();
  const unauthenticated = await app.request('/api/import/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      accountId: 'missing',
      parser: 'xlsx',
      contentsBase64,
      mapping,
    }),
  });
  expect(unauthenticated.status).toBe(401);

  const registered = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      email: `import-xlsx-totp-${Date.now()}@example.com`,
      password,
    }),
  });
  const passwordOnly = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(registered),
    },
    body: JSON.stringify({
      accountId: 'missing',
      parser: 'xlsx',
      contentsBase64,
      mapping,
    }),
  });
  expect(passwordOnly.status).toBe(403);

  const ownerEmail = `import-xlsx-owner-${Date.now()}@example.com`;
  const viewerEmail = `import-xlsx-viewer-${Date.now()}@example.com`;
  const strangerEmail = `import-xlsx-stranger-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const strangerCookies = await enrolledCookies(app, strangerEmail);
  const ownerAccount = await createCashAccount(app, ownerCookies);

  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
  expect(created.status).toBe(200);
  const household = (await created.json()) as { id: string };
  const invited = await app.request(
    `/api/households/${household.id}/invitations`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: ownerCookies,
      },
      body: JSON.stringify({ email: viewerEmail, role: 'viewer' }),
    },
  );
  const invitation = (await invited.json()) as { token: string };
  const accepted = await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: viewerCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  expect(accepted.status).toBe(200);

  const householdAccount = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify({
      name: 'Household cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  expect(householdAccount.status).toBe(200);
  const householdCash = (await householdAccount.json()) as { id: string };

  const viewerPreview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: viewerCookies,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify({
      accountId: householdCash.id,
      parser: 'xlsx',
      contentsBase64,
      mapping,
    }),
  });
  expect(viewerPreview.status).toBe(403);

  const ownerPreview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify({
      accountId: householdCash.id,
      parser: 'xlsx',
      contentsBase64,
      mapping,
    }),
  });
  expect(ownerPreview.status).toBe(200);
  const ownerBatch = (await ownerPreview.json()) as { id: string };
  const viewerCommit = await app.request(
    `/api/import/batches/${ownerBatch.id}/commit`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: viewerCookies,
        'x-monvra-workspace': household.id,
      },
      body: JSON.stringify({}),
    },
  );
  expect(viewerCommit.status).toBe(403);

  const owner = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [ownerEmail],
  );
  const stolen = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: strangerCookies,
      'x-monvra-workspace': `personal-${owner.rows[0]?.id}`,
    },
    body: JSON.stringify({
      accountId: ownerAccount.id,
      parser: 'xlsx',
      contentsBase64,
      mapping,
    }),
  });
  expect(stolen.status).toBe(403);
});
