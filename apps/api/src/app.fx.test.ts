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

async function signUp(
  app: ReturnType<typeof createTestApp>,
  email: string,
): Promise<Response> {
  return app.request('/api/auth/sign-up/email', {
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
}

async function enrollTotp(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<string> {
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

async function enrolledCookies(
  app: ReturnType<typeof createTestApp>,
  email: string,
): Promise<string> {
  const registered = await signUp(app, email);
  expect(registered.status).toBe(200);
  return enrollTotp(app, cookieHeader(registered));
}

test('unauthenticated FX rate requests fail closed', async () => {
  const app = createTestApp();
  const currencies = await app.request('/api/currencies');
  const listed = await app.request('/api/fx/rates');
  const created = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '305.25',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(currencies.status).toBe(401);
  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read or write FX rates', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `fx-totp-${Date.now()}@example.com`);
  const cookies = cookieHeader(registered);
  const listed = await app.request('/api/fx/rates', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(403);
});

test('an enrolled user can list the currency catalogue', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `fx-catalogue-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/currencies', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as {
    currencies: Array<{ code: string; minorUnit: number }>;
  };
  expect(payload.currencies.some((currency) => currency.code === 'LKR')).toBe(
    true,
  );
  expect(
    payload.currencies.find((currency) => currency.code === 'JPY')?.minorUnit,
  ).toBe(0);
});

test('an enrolled user can append manual rates and list history', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `fx-owner-${Date.now()}@example.com`,
  );

  const created = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '305.25',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(created.status).toBe(200);
  const first = (await created.json()) as {
    id: string;
    numerator: number;
    denominator: number;
    source: string;
  };
  expect(first).toMatchObject({
    numerator: 1221,
    denominator: 4,
    source: 'manual',
  });

  const correction = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '310',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(correction.status).toBe(200);

  const listed = await app.request('/api/fx/rates', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as {
    rates: Array<{ id: string; numerator: number; effectiveOn: string }>;
  };
  expect(payload.rates).toHaveLength(2);
  expect(
    payload.rates
      .map((rate) => rate.numerator)
      .sort((left, right) => left - right),
  ).toEqual([310, 1221]);
  expect(payload.rates.every((rate) => rate.effectiveOn === '2026-12-20')).toBe(
    true,
  );
});

test('conversion uses a stored rate, inverse lookup, and user override', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `fx-convert-${Date.now()}@example.com`,
  );

  const created = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '305.25',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(created.status).toBe(200);

  const converted = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 1000,
      currency: 'USD',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(converted.status).toBe(200);
  const snapshot = (await converted.json()) as {
    original: { amountMinor: number; currency: string };
    converted: { amountMinor: number; currency: string };
    source: string;
    effectiveOn: string;
  };
  expect(snapshot.original).toEqual({ amountMinor: 1000, currency: 'USD' });
  expect(snapshot.converted).toEqual({ amountMinor: 305250, currency: 'LKR' });
  expect(snapshot.source).toBe('manual');
  expect(snapshot.effectiveOn).toBe('2026-12-20');

  const inverse = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 305250,
      currency: 'LKR',
      targetCurrency: 'USD',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(inverse.status).toBe(200);

  const override = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 1000,
      currency: 'USD',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-20',
      overrideRate: '300',
    }),
  });
  expect(override.status).toBe(200);
  const overrideSnapshot = (await override.json()) as {
    source: string;
    converted: { amountMinor: number };
  };
  expect(overrideSnapshot.source).toBe('user_override');
  expect(overrideSnapshot.converted.amountMinor).toBe(300000);

  const history = await app.request('/api/fx/rates', {
    headers: { origin, cookie: cookies },
  });
  const historyPayload = (await history.json()) as { rates: unknown[] };
  expect(historyPayload.rates).toHaveLength(1);
});

test('missing rates fail closed and same-currency conversion needs no stored rate', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `fx-missing-${Date.now()}@example.com`,
  );

  const missing = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 1000,
      currency: 'USD',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(missing.status).toBe(400);

  const identity = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 2500,
      currency: 'LKR',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(identity.status).toBe(200);
  const payload = (await identity.json()) as {
    converted: { amountMinor: number; currency: string };
  };
  expect(payload.converted).toEqual({ amountMinor: 2500, currency: 'LKR' });
});

test('one user cannot read another user snapshots', async () => {
  const app = createTestApp();
  const owner = await enrolledCookies(
    app,
    `fx-snap-a-${Date.now()}@example.com`,
  );
  const other = await enrolledCookies(
    app,
    `fx-snap-b-${Date.now()}@example.com`,
  );

  const converted = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: owner,
    },
    body: JSON.stringify({
      amountMinor: 100,
      currency: 'LKR',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-22',
    }),
  });
  expect(converted.status).toBe(200);

  const listed = await app.request('/api/fx/snapshots', {
    headers: { origin, cookie: other },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as { snapshots: unknown[] };
  expect(payload.snapshots).toEqual([]);
});

test('changing primary currency does not rewrite stored snapshots', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `fx-pref-${Date.now()}@example.com`,
  );
  const converted = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 2500,
      currency: 'LKR',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-22',
    }),
  });
  expect(converted.status).toBe(200);

  const updated = await app.request('/api/preferences', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'USD',
    }),
  });
  expect(updated.status).toBe(200);

  const listed = await app.request('/api/fx/snapshots', {
    headers: { origin, cookie: cookies },
  });
  const payload = (await listed.json()) as {
    snapshots: Array<{ original: { currency: string } }>;
  };
  expect(payload.snapshots[0]?.original.currency).toBe('LKR');
});

test('one user cannot read another user rates', async () => {
  const app = createTestApp();
  const ownerCookies = await enrolledCookies(
    app,
    `fx-a-${Date.now()}@example.com`,
  );
  const otherCookies = await enrolledCookies(
    app,
    `fx-b-${Date.now()}@example.com`,
  );

  const created = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '300',
      effectiveOn: '2026-12-21',
    }),
  });
  expect(created.status).toBe(200);

  const listed = await app.request('/api/fx/rates', {
    headers: { origin, cookie: otherCookies },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as { rates: unknown[] };
  expect(payload.rates).toEqual([]);
});

test('account export includes the owner FX rates and snapshots without secrets', async () => {
  const app = createTestApp();
  const email = `fx-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const otherCookies = await enrolledCookies(
    app,
    `fx-export-other-${Date.now()}@example.com`,
  );

  const created = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '305.25',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(created.status).toBe(200);

  const converted = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 10000,
      currency: 'USD',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-20',
    }),
  });
  expect(converted.status).toBe(200);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    user?: { email?: string };
    fxRates?: Array<{
      baseCurrency: string;
      quoteCurrency: string;
      numerator: number;
      denominator: number;
    }>;
    fxSnapshots?: Array<{
      original: { amountMinor: number; currency: string };
      converted: { amountMinor: number; currency: string };
    }>;
  };
  expect(payload.user?.email).toBe(email);
  expect(payload.fxRates).toEqual([
    expect.objectContaining({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      numerator: 1221,
      denominator: 4,
    }),
  ]);
  expect(payload.fxSnapshots).toEqual([
    expect.objectContaining({
      original: { amountMinor: 10000, currency: 'USD' },
      converted: { amountMinor: 3052500, currency: 'LKR' },
    }),
  ]);
  expect(JSON.stringify(payload)).not.toMatch(
    /password|secret|backupCodes|token/i,
  );

  const otherExport = await app.request('/api/account/export', {
    headers: { origin, cookie: otherCookies },
  });
  const otherPayload = (await otherExport.json()) as {
    fxRates?: unknown[];
    fxSnapshots?: unknown[];
  };
  expect(otherPayload.fxRates).toEqual([]);
  expect(otherPayload.fxSnapshots).toEqual([]);
});

test('password-confirmed deletion removes the owner FX rows', async () => {
  const app = createTestApp();
  const email = `fx-delete-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);

  const created = await app.request('/api/fx/rates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      rate: '300',
      effectiveOn: '2026-12-21',
    }),
  });
  expect(created.status).toBe(200);

  const converted = await app.request('/api/fx/convert', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      amountMinor: 10000,
      currency: 'USD',
      targetCurrency: 'LKR',
      effectiveOn: '2026-12-21',
    }),
  });
  expect(converted.status).toBe(200);

  const owner = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = owner.rows[0]?.id;
  expect(userId).toBeTruthy();

  const missingPassword = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({}),
  });
  expect(missingPassword.status).toBe(400);
  const remainingRates = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM "fx_rate" WHERE "userId" = $1',
    [userId],
  );
  expect(remainingRates.rows[0]?.count).toBe('1');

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

  const rates = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM "fx_rate" WHERE "userId" = $1',
    [userId],
  );
  const snapshots = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM "fx_conversion_snapshot" WHERE "userId" = $1',
    [userId],
  );
  expect(rates.rows[0]?.count).toBe('0');
  expect(snapshots.rows[0]?.count).toBe('0');
});
