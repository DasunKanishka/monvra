import { createHmac } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { writeSyntheticActualZip } from './migration-fixture.js';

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

function actualPreviewBody() {
  return {
    source: 'actual' as const,
    contentsBase64: Buffer.from(writeSyntheticActualZip()).toString('base64'),
  };
}

const fireflyTransactions = `type,currency_code,amount,date,description,source_name,source_type,destination_name,destination_type,category,budget,bill,tags,notes
Withdrawal,LKR,-25.00,2026-12-23T10:00:00+05:30,Market,Cash tin,Asset account,Market,Expense account,Food,,,,
`;

async function listedAccounts(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
) {
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  return (await accounts.json()) as {
    accounts: Array<{ name: string; balanceMinor: number }>;
  };
}

async function journalCount(email: string): Promise<number> {
  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "journal_entry" WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  return Number(journals.rows[0]?.count ?? '0');
}

test('unauthenticated migration preview fails closed', async () => {
  const app = createTestApp();
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(preview.status).toBe(401);
});

test('password-only sessions cannot preview a migration', async () => {
  const app = createTestApp();
  const registered = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      email: `migration-totp-${Date.now()}@example.com`,
      password,
    }),
  });
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(registered),
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(preview.status).toBe(403);
});

test('an enrolled user can preview a synthetic LKR Actual zip without changing books', async () => {
  const app = createTestApp();
  const email = `migration-actual-preview-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(preview.status).toBe(200);
  const payload = (await preview.json()) as {
    status: string;
    accounts: Array<{ name: string }>;
    transactions: Array<{ amountMinor: number; kind: string }>;
    report: Array<{ sourceKind: string; imported: boolean }>;
  };
  expect(payload.status).toBe('preview');
  expect(payload.accounts.map((account) => account.name)).toContain('Cash tin');
  expect(payload.transactions[0]).toEqual(
    expect.objectContaining({ amountMinor: -2500, kind: 'expense' }),
  );
  expect(payload.report).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sourceKind: 'rule', imported: false }),
    ]),
  );
  expect((await listedAccounts(app, cookies)).accounts).toEqual([]);
  expect(await journalCount(email)).toBe(0);
});

test('an enrolled user can preview a synthetic LKR Firefly transactions CSV', async () => {
  const app = createTestApp();
  const email = `migration-firefly-preview-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      source: 'firefly',
      files: [{ name: 'transactions.csv', contents: fireflyTransactions }],
    }),
  });
  expect(preview.status).toBe(200);
  const payload = (await preview.json()) as {
    id: string;
    transactions: Array<{ amountMinor: number }>;
    report: Array<{ reason: string }>;
  };
  expect(payload.transactions[0]?.amountMinor).toBe(-2500);
  expect(payload.report.map((item) => item.reason)).toContain(
    'Firefly budgets CSV omitted',
  );
  expect((await listedAccounts(app, cookies)).accounts).toEqual([]);
  expect(await journalCount(email)).toBe(0);

  const committed = await app.request(
    `/api/import/migration/${payload.id}/commit`,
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
  expect((await listedAccounts(app, cookies)).accounts[0]?.balanceMinor).toBe(
    -2500,
  );
});

test('encrypted, incomplete, unreadable, or oversized migration uploads fail closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `migration-invalid-${Date.now()}@example.com`,
  );
  const headers = {
    'content-type': 'application/json',
    origin,
    cookie: cookies,
  };
  const incomplete = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'actual',
      contentsBase64: Buffer.from('not-a-zip').toString('base64'),
    }),
  });
  expect(incomplete.status).toBe(400);

  const encryptedBytes = Uint8Array.from(writeSyntheticActualZip());
  encryptedBytes[6] = (encryptedBytes[6] ?? 0) | 0x01;
  const encrypted = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'actual',
      contentsBase64: Buffer.from(encryptedBytes).toString('base64'),
    }),
  });
  expect(encrypted.status).toBe(400);

  const oversized = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'firefly',
      files: [
        {
          name: 'transactions.csv',
          contents: `${fireflyTransactions}${'x'.repeat(512_001)}`,
        },
      ],
    }),
  });
  expect(oversized.status).toBe(400);
});

test('commit into an empty workspace posts LKR books and deletes upload bytes', async () => {
  const memory = createMemoryFiles();
  const app = createTestApp(memory.store);
  const email = `migration-commit-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(preview.status).toBe(200);
  const batch = (await preview.json()) as { id: string };
  expect([...memory.files.keys()].some((key) => key.includes(batch.id))).toBe(
    true,
  );

  const committed = await app.request(
    `/api/import/migration/${batch.id}/commit`,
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
  const listed = await listedAccounts(app, cookies);
  expect(listed.accounts[0]?.name).toBe('Cash tin');
  expect(listed.accounts[0]?.balanceMinor).toBe(-2500);
  expect([...memory.files.keys()].some((key) => key.includes(batch.id))).toBe(
    false,
  );

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const books = (await exported.json()) as {
    financialAccounts?: Array<{ name: string }>;
  };
  expect(
    books.financialAccounts?.some((account) => account.name === 'Cash tin'),
  ).toBe(true);

  const reverse = await app.request(`/api/import/batches/${batch.id}/reverse`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({}),
  });
  expect(reverse.status).not.toBe(200);
  expect((await listedAccounts(app, cookies)).accounts[0]?.balanceMinor).toBe(
    -2500,
  );
});

test('a failed migration commit leaves the workspace empty', async () => {
  const memory = createMemoryFiles();
  const app = createTestApp(memory.store);
  const cookies = await enrolledCookies(
    app,
    `migration-rollback-${Date.now()}@example.com`,
  );
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  const batch = (await preview.json()) as { id: string };
  const key = [...memory.files.keys()].find((item) => item.includes(batch.id));
  expect(key).toBeTruthy();
  memory.files.set(key!, 'not-json');
  const committed = await app.request(
    `/api/import/migration/${batch.id}/commit`,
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
  expect(committed.status).toBe(400);
  expect((await listedAccounts(app, cookies)).accounts).toEqual([]);
});

test('discard deletes raw migration bytes and a non-empty workspace rejects migration', async () => {
  const memory = createMemoryFiles();
  const app = createTestApp(memory.store);
  const cookies = await enrolledCookies(
    app,
    `migration-discard-${Date.now()}@example.com`,
  );
  const preview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  const batch = (await preview.json()) as { id: string };
  const discarded = await app.request(
    `/api/import/migration/${batch.id}/discard`,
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
  expect([...memory.files.keys()].some((key) => key.includes(batch.id))).toBe(
    false,
  );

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
  const rejected = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(rejected.status).toBe(400);
});

test('a viewer cannot migrate and one member cannot migrate into another personal workspace', async () => {
  const app = createTestApp();
  const ownerEmail = `migration-owner-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const viewerEmail = `migration-viewer-${Date.now()}@example.com`;
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const strangerCookies = await enrolledCookies(
    app,
    `migration-stranger-${Date.now()}@example.com`,
  );
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'House' }),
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

  const viewerPreview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: viewerCookies,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(viewerPreview.status).toBe(403);

  const ownerPreview = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(ownerPreview.status).toBe(200);
  const ownerBatch = (await ownerPreview.json()) as { id: string };
  const viewerCommit = await app.request(
    `/api/import/migration/${ownerBatch.id}/commit`,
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

  const ownerUser = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [ownerEmail],
  );
  const stolen = await app.request('/api/import/migration/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: strangerCookies,
      'x-monvra-workspace': `personal-${ownerUser.rows[0]?.id}`,
    },
    body: JSON.stringify(actualPreviewBody()),
  });
  expect(stolen.status).toBe(403);
});
