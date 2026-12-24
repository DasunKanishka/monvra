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

function createTestApp() {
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
