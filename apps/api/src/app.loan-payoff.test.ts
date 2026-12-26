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

async function createLoan(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  input: {
    name: string;
    principalMinor: number;
    paymentMinor: number;
    nextDueOn: string;
  },
) {
  const created = await app.request('/api/planning/loans', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: input.name,
      principalMinor: input.principalMinor,
      rateNumerator: 0,
      rateDenominator: 1,
      paymentMinor: input.paymentMinor,
      nextDueOn: input.nextDueOn,
    }),
  });
  expect(created.status).toBe(200);
  return (await created.json()) as {
    id: string;
    remainingPrincipalMinor: number;
    schedule: Array<{ id: string; status: string }>;
  };
}

test('payoff returns both strategies for two LKR loans without changing books', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-loans-${Date.now()}@example.com`,
  );
  const first = await createLoan(app, cookies, {
    name: 'Small loan',
    principalMinor: 40000,
    paymentMinor: 10000,
    nextDueOn: todayOn(),
  });
  const second = await createLoan(app, cookies, {
    name: 'Large loan',
    principalMinor: 80000,
    paymentMinor: 10000,
    nextDueOn: todayOn(),
  });

  const cashBefore = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const safeBefore = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  expect(cashBefore.status).toBe(200);
  expect(safeBefore.status).toBe(200);
  const cashBeforeBody = await cashBefore.json();
  const safeBeforeBody = await safeBefore.json();

  const payoff = await app.request('/api/planning/payoff?extraMinor=5000', {
    headers: { origin, cookie: cookies },
  });
  expect(payoff.status).toBe(200);
  const body = (await payoff.json()) as {
    extraMinor: number;
    currency: string;
    debts: Array<{ id: string }>;
    snowball: { payoffOn: string; totalInterestMinor: number };
    avalanche: { payoffOn: string; totalInterestMinor: number };
  };
  expect(body.extraMinor).toBe(5000);
  expect(body.currency).toBe('LKR');
  expect(body.debts).toHaveLength(2);
  expect(body.snowball.payoffOn).toBeTruthy();
  expect(body.avalanche.payoffOn).toBeTruthy();
  expect(body.snowball.totalInterestMinor).toBe(0);
  expect(body.avalanche.totalInterestMinor).toBe(0);

  const loans = await app.request('/api/planning/loans', {
    headers: { origin, cookie: cookies },
  });
  const loanBody = (await loans.json()) as {
    loans: Array<{
      id: string;
      remainingPrincipalMinor: number;
      schedule: Array<{ status: string }>;
    }>;
  };
  expect(
    loanBody.loans.find((loan) => loan.id === first.id)
      ?.remainingPrincipalMinor,
  ).toBe(40000);
  expect(
    loanBody.loans.find((loan) => loan.id === second.id)
      ?.remainingPrincipalMinor,
  ).toBe(80000);
  expect(
    loanBody.loans.every((loan) =>
      loan.schedule.every((row) => row.status === 'unpaid'),
    ),
  ).toBe(true);

  const cashAfter = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const safeAfter = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  expect(await cashAfter.json()).toEqual(cashBeforeBody);
  expect(await safeAfter.json()).toEqual(safeBeforeBody);
});

test('empty books return an honest empty payoff result', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-empty-${Date.now()}@example.com`,
  );
  const payoff = await app.request('/api/planning/payoff', {
    headers: { origin, cookie: cookies },
  });
  expect(payoff.status).toBe(200);
  const body = (await payoff.json()) as {
    debts: unknown[];
    snowball: { payments?: unknown[] };
    avalanche: { payments?: unknown[] };
  };
  expect(body.debts).toEqual([]);
});

async function createCard(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  name: string,
  amountMinor: number,
) {
  const created = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name, kind: 'credit_card', currency: 'LKR' }),
  });
  expect(created.status).toBe(200);
  const card = (await created.json()) as { id: string };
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
      accountId: card.id,
      amountMinor,
      currency: 'LKR',
    }),
  });
  expect(posted.status).toBe(200);
  return card.id;
}

test('saving terms for an outstanding LKR card persists and is returned on the next GET', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-card-terms-${Date.now()}@example.com`,
  );
  const cardId = await createCard(app, cookies, 'Visa', 120000);
  const saved = await app.request(`/api/planning/payoff/cards/${cardId}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(saved.status).toBe(200);

  const payoff = await app.request('/api/planning/payoff', {
    headers: { origin, cookie: cookies },
  });
  expect(payoff.status).toBe(200);
  const body = (await payoff.json()) as {
    debts: Array<{
      id: string;
      remainingPrincipalMinor: number;
      paymentMinor: number;
      nextDueOn: string;
    }>;
    snowball: { payoffOn: string };
  };
  expect(body.debts).toEqual([
    expect.objectContaining({
      id: cardId,
      remainingPrincipalMinor: 120000,
      paymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  ]);
  expect(body.snowball.payoffOn).toBeTruthy();
});

test('an outstanding card with missing terms fails the planner run closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-card-missing-${Date.now()}@example.com`,
  );
  await createCard(app, cookies, 'Visa', 120000);
  const payoff = await app.request('/api/planning/payoff', {
    headers: { origin, cookie: cookies },
  });
  expect(payoff.status).toBe(400);
});

test('terms for a non-card account are rejected', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-noncard-${Date.now()}@example.com`,
  );
  const cash = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  const cashBody = (await cash.json()) as { id: string };
  const saved = await app.request(`/api/planning/payoff/cards/${cashBody.id}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(saved.status).toBe(400);
});

test('saving terms writes no journal', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-card-journal-${Date.now()}@example.com`,
  );
  const cardId = await createCard(app, cookies, 'Visa', 120000);
  const owner = await pool.query<{ id: string }>(
    `SELECT u.id FROM "user" u
     JOIN "financial_account" fa ON fa."userId" = u.id
     WHERE fa.id = $1`,
    [cardId],
  );
  const userId = owner.rows[0]?.id;
  const before = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "journal_entry" WHERE "userId" = $1',
    [userId],
  );
  const saved = await app.request(`/api/planning/payoff/cards/${cardId}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(saved.status).toBe(200);
  const after = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "journal_entry" WHERE "userId" = $1',
    [userId],
  );
  expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
});

test('unauthenticated and password-only payoff requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/planning/payoff');
  const saved = await app.request('/api/planning/payoff/cards/missing', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(listed.status).toBe(401);
  expect(saved.status).toBe(401);

  const registered = await signUp(app, `payoff-totp-${Date.now()}@example.com`);
  const passwordOnly = await app.request('/api/planning/payoff', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(passwordOnly.status).toBe(403);
});

test('mixed-currency outstanding debts fail the planner run closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-fx-${Date.now()}@example.com`,
  );
  await createLoan(app, cookies, {
    name: 'LKR loan',
    principalMinor: 40000,
    paymentMinor: 10000,
    nextDueOn: todayOn(),
  });
  const usd = await app.request('/api/planning/loans', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'USD loan',
      principalMinor: 40000,
      rateNumerator: 0,
      rateDenominator: 1,
      paymentMinor: 10000,
      nextDueOn: todayOn(),
      currency: 'USD',
    }),
  });
  expect(usd.status).toBe(200);
  const payoff = await app.request('/api/planning/payoff', {
    headers: { origin, cookie: cookies },
  });
  expect(payoff.status).toBe(400);
});

test('another user cannot read personal card payoff terms', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-owner-${Date.now()}@example.com`,
  );
  const cardId = await createCard(app, cookies, 'Visa', 120000);
  const saved = await app.request(`/api/planning/payoff/cards/${cardId}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(saved.status).toBe(200);

  const otherCookies = await enrolledCookies(
    app,
    `payoff-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/planning/payoff', {
    headers: { origin, cookie: otherCookies },
  });
  expect(other.status).toBe(200);
  const body = (await other.json()) as { debts: unknown[] };
  expect(body.debts).toEqual([]);
});

test('export includes card payoff terms and deletion removes them', async () => {
  const app = createTestApp();
  const email = `payoff-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const cardId = await createCard(app, cookies, 'Visa', 120000);
  const saved = await app.request(`/api/planning/payoff/cards/${cardId}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(saved.status).toBe(200);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    cardPayoffTerms?: Array<{ financialAccountId: string }>;
  };
  expect(payload.cardPayoffTerms?.[0]?.financialAccountId).toBe(cardId);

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
    'SELECT count(*)::text AS count FROM card_payoff_term WHERE "userId" = $1',
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
});

test('a household viewer can read a plan and cannot save card terms', async () => {
  const app = createTestApp();
  const ownerCookies = await enrolledCookies(
    app,
    `payoff-hh-owner-${Date.now()}@example.com`,
  );
  const viewerEmail = `payoff-hh-viewer-${Date.now()}@example.com`;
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
  const card = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: { ...ownerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Household card',
      kind: 'credit_card',
      currency: 'LKR',
    }),
  });
  const cardBody = (await card.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: { ...ownerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: cardBody.id,
      amountMinor: 120000,
      currency: 'LKR',
    }),
  });
  const saved = await app.request(`/api/planning/payoff/cards/${cardBody.id}`, {
    method: 'PUT',
    headers: { ...ownerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      rateNumerator: 12,
      rateDenominator: 100,
      minimumPaymentMinor: 5000,
      nextDueOn: todayOn(),
    }),
  });
  expect(saved.status).toBe(200);

  const viewerHeaders = {
    origin,
    cookie: viewerCookies,
    'x-monvra-workspace': household.id,
  };
  const listed = await app.request('/api/planning/payoff', {
    headers: viewerHeaders,
  });
  expect(listed.status).toBe(200);
  const plan = (await listed.json()) as { debts: Array<{ id: string }> };
  expect(plan.debts[0]?.id).toBe(cardBody.id);

  const refused = await app.request(
    `/api/planning/payoff/cards/${cardBody.id}`,
    {
      method: 'PUT',
      headers: { ...viewerHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        rateNumerator: 18,
        rateDenominator: 100,
        minimumPaymentMinor: 6000,
        nextDueOn: todayOn(),
      }),
    },
  );
  expect(refused.status).toBe(403);
});

test('existing loan list request shape stays unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `payoff-loan-shape-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/planning/loans', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({ loans: [] });
});
