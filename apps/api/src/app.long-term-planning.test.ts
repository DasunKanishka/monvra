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

function todayOn(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
  }).format(new Date());
}

function plusYears(years: number): string {
  const [year, month, day] = todayOn().split('-').map(Number);
  return `${String((year ?? 2026) + years).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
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

async function createCash(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  name: string,
  currency: string,
  amountMinor: number,
) {
  const created = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name, kind: 'cash', currency }),
  });
  expect(created.status).toBe(200);
  const account = (await created.json()) as { id: string };
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: account.id,
      amountMinor,
      currency,
    }),
  });
  expect(posted.status).toBe(200);
  return account.id;
}

function goalBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'House',
    kind: 'goal',
    targetAmountMinor: 500_000,
    targetOn: plusYears(2),
    monthlyIncomeOverrideMinor: 20_000,
    monthlySpendingOverrideMinor: 10_000,
    returnBps: 0,
    volatilityBps: 0,
    inflationBps: 0,
    seed: 42,
    ...overrides,
  };
}

function retirementBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Later',
    kind: 'retirement',
    retirementOn: plusYears(5),
    retirementSpendingMinor: 15_000,
    planUntilOn: plusYears(20),
    monthlyIncomeOverrideMinor: 20_000,
    monthlySpendingOverrideMinor: 10_000,
    returnBps: 0,
    volatilityBps: 0,
    inflationBps: 0,
    seed: 7,
    ...overrides,
  };
}

test('an enrolled writer can save goal and retirement scenarios and list them later', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ltp-save-${Date.now()}@example.com`,
  );

  const goal = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(goalBody()),
  });
  expect(goal.status).toBe(200);
  const goalSaved = (await goal.json()) as { id: string; seed: number };
  expect(goalSaved.seed).toBe(42);

  const retirement = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(retirementBody()),
  });
  expect(retirement.status).toBe(200);

  const listed = await app.request('/api/planning/scenarios', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  const body = (await listed.json()) as {
    scenarios: Array<{ name: string; kind: string; seed: number }>;
  };
  expect(body.scenarios).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'House', kind: 'goal', seed: 42 }),
      expect.objectContaining({ name: 'Later', kind: 'retirement', seed: 7 }),
    ]),
  );
});

test('saving a scenario writes no journal', async () => {
  const app = createTestApp();
  const email = `ltp-journal-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = user.rows[0]?.id;
  const before = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "journal_entry" WHERE "userId" = $1',
    [userId],
  );
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(goalBody()),
  });
  expect(saved.status).toBe(200);
  const after = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "journal_entry" WHERE "userId" = $1',
    [userId],
  );
  expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
});

test('a snapshot returns the converted pot without changing books', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ltp-snapshot-${Date.now()}@example.com`,
  );
  await createCash(app, cookies, 'Cash tin', 'LKR', 80_000);
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(goalBody()),
  });
  const scenario = (await saved.json()) as { id: string };

  const cashBefore = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const safeBefore = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  const accountsBefore = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const cashBeforeBody = await cashBefore.json();
  const safeBeforeBody = await safeBefore.json();
  const accountsBeforeBody = await accountsBefore.json();

  const snapshot = await app.request(
    `/api/planning/scenarios/${scenario.id}/snapshot`,
    { headers: { origin, cookie: cookies } },
  );
  expect(snapshot.status).toBe(200);
  const body = (await snapshot.json()) as {
    startPotMinor: number;
    monthlyIncomeMinor: number;
    monthlySpendingMinor: number;
    seed?: number;
    scenario: { seed: number };
    unvaluedHoldings: unknown[];
    journal: null;
  };
  expect(body.startPotMinor).toBe(80_000);
  expect(body.monthlyIncomeMinor).toBe(20_000);
  expect(body.monthlySpendingMinor).toBe(10_000);
  expect(body.scenario.seed).toBe(42);
  expect(body.unvaluedHoldings).toEqual([]);
  expect(body.journal).toBeNull();

  const cashAfter = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const safeAfter = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  const accountsAfter = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  expect(await cashAfter.json()).toEqual(cashBeforeBody);
  expect(await safeAfter.json()).toEqual(safeBeforeBody);
  expect(await accountsAfter.json()).toEqual(accountsBeforeBody);
});

test('missing FX fails a snapshot closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ltp-fx-${Date.now()}@example.com`,
  );
  await createCash(app, cookies, 'USD tin', 'USD', 1_000);
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(goalBody()),
  });
  const scenario = (await saved.json()) as { id: string };
  const snapshot = await app.request(
    `/api/planning/scenarios/${scenario.id}/snapshot`,
    { headers: { origin, cookie: cookies } },
  );
  expect(snapshot.status).toBe(400);
});

test('unauthenticated and password-only scenario requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/planning/scenarios');
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(goalBody()),
  });
  expect(listed.status).toBe(401);
  expect(saved.status).toBe(401);

  const registered = await signUp(app, `ltp-totp-${Date.now()}@example.com`);
  const passwordOnly = await app.request('/api/planning/scenarios', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(passwordOnly.status).toBe(403);
});

test('another user cannot read personal scenarios', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ltp-owner-${Date.now()}@example.com`,
  );
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(goalBody()),
  });
  expect(saved.status).toBe(200);
  const scenario = (await saved.json()) as { id: string };

  const otherCookies = await enrolledCookies(
    app,
    `ltp-other-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/planning/scenarios', {
    headers: { origin, cookie: otherCookies },
  });
  expect(listed.status).toBe(200);
  const body = (await listed.json()) as { scenarios: unknown[] };
  expect(body.scenarios).toEqual([]);

  const snapshot = await app.request(
    `/api/planning/scenarios/${scenario.id}/snapshot`,
    { headers: { origin, cookie: otherCookies } },
  );
  expect(snapshot.status).toBe(404);
});

test('export includes scenarios and deletion removes them', async () => {
  const app = createTestApp();
  const email = `ltp-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(goalBody()),
  });
  expect(saved.status).toBe(200);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    longTermScenarios?: Array<{ name: string }>;
  };
  expect(payload.longTermScenarios?.[0]?.name).toBe('House');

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
    'SELECT count(*)::text AS count FROM "long_term_scenario" WHERE "userId" = $1',
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
});

test('a household viewer can read a scenario and cannot save', async () => {
  const app = createTestApp();
  const ownerCookies = await enrolledCookies(
    app,
    `ltp-hh-owner-${Date.now()}@example.com`,
  );
  const viewerEmail = `ltp-hh-viewer-${Date.now()}@example.com`;
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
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

  const ownerHeaders = {
    origin,
    cookie: ownerCookies,
    'x-monvra-workspace': household.id,
  };
  const saved = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: { ...ownerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify(goalBody({ name: 'Household goal' })),
  });
  expect(saved.status).toBe(200);
  const scenario = (await saved.json()) as { id: string };

  const viewerHeaders = {
    origin,
    cookie: viewerCookies,
    'x-monvra-workspace': household.id,
  };
  const listed = await app.request('/api/planning/scenarios', {
    headers: viewerHeaders,
  });
  expect(listed.status).toBe(200);
  const listedBody = (await listed.json()) as {
    scenarios: Array<{ id: string }>;
  };
  expect(listedBody.scenarios.some((row) => row.id === scenario.id)).toBe(true);

  const refused = await app.request('/api/planning/scenarios', {
    method: 'POST',
    headers: { ...viewerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify(goalBody({ name: 'Viewer goal' })),
  });
  expect(refused.status).toBe(403);
});
