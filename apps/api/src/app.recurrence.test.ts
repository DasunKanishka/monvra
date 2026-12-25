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

async function openFundedCash(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<string> {
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  expect(account.status).toBe(200);
  const accountBody = (await account.json()) as { id: string };
  const opened = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-01-01',
      kind: 'opening_balance',
      accountId: accountBody.id,
      amountMinor: 1000000,
      currency: 'LKR',
    }),
  });
  expect(opened.status).toBe(200);
  return accountBody.id;
}

async function postExpense(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  accountId: string,
  date: string,
  payee = 'Dialog',
): Promise<void> {
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date,
      kind: 'expense',
      accountId,
      amountMinor: 250000,
      currency: 'LKR',
      payee,
    }),
  });
  expect(posted.status).toBe(200);
}

async function cashBalance(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<number> {
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const body = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  return body.accounts[0]?.balanceMinor ?? 0;
}

test('empty books return no recurrence candidates', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `recurrence-empty-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({ candidates: [] });
});

test('detection returns a monthly candidate without changing balances or bills', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `recurrence-detect-${Date.now()}@example.com`,
  );
  const accountId = await openFundedCash(app, cookies);
  await postExpense(app, cookies, accountId, '2026-01-10');
  await postExpense(app, cookies, accountId, '2026-02-10');
  await postExpense(app, cookies, accountId, '2026-03-10');
  const balanceBefore = await cashBalance(app, cookies);

  const listed = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  const body = (await listed.json()) as {
    candidates: Array<{
      name: string;
      cadence: string;
      amountMinor: number;
      currency: string;
    }>;
  };
  expect(body.candidates).toHaveLength(1);
  expect(body.candidates[0]).toMatchObject({
    name: 'Dialog',
    cadence: 'monthly',
    amountMinor: 250000,
    currency: 'LKR',
  });
  expect(await cashBalance(app, cookies)).toBe(balanceBefore);

  const bills = await app.request('/api/planning/bills', {
    headers: { origin, cookie: cookies },
  });
  expect(bills.status).toBe(200);
  expect(await bills.json()).toEqual({ bills: [] });
});

test('accept creates a bill and leaves past posts unlinked', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `recurrence-accept-${Date.now()}@example.com`,
  );
  const accountId = await openFundedCash(app, cookies);
  await postExpense(app, cookies, accountId, '2026-01-10');
  await postExpense(app, cookies, accountId, '2026-02-10');
  await postExpense(app, cookies, accountId, '2026-03-10');
  const balanceBefore = await cashBalance(app, cookies);

  const listed = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  const detected = (await listed.json()) as {
    candidates: Array<{ id: string; nextDueOn: string }>;
  };
  const candidateId = detected.candidates[0]?.id;
  expect(candidateId).toBeTruthy();

  const accepted = await app.request('/api/planning/recurrence/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ candidateId }),
  });
  expect(accepted.status).toBe(200);
  const bill = (await accepted.json()) as {
    name: string;
    expectedAmountMinor: number;
    cadence: string;
    nextDueOn: string;
    occurrences: Array<{ status: string; linkedTransactionId: string | null }>;
  };
  expect(bill.name).toBe('Dialog');
  expect(bill.expectedAmountMinor).toBe(250000);
  expect(bill.cadence).toBe('monthly');
  expect(bill.nextDueOn).toBe(detected.candidates[0]?.nextDueOn);
  expect(
    bill.occurrences.every((occurrence) => occurrence.status === 'unpaid'),
  ).toBe(true);
  expect(
    bill.occurrences.every(
      (occurrence) => occurrence.linkedTransactionId == null,
    ),
  ).toBe(true);
  expect(await cashBalance(app, cookies)).toBe(balanceBefore);

  const after = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  expect(await after.json()).toEqual({ candidates: [] });
});

test('dismiss hides the same evidence set and a gone candidate fails closed', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `recurrence-dismiss-${Date.now()}@example.com`,
  );
  const accountId = await openFundedCash(app, cookies);
  await postExpense(app, cookies, accountId, '2026-01-10');
  await postExpense(app, cookies, accountId, '2026-02-10');
  await postExpense(app, cookies, accountId, '2026-03-10');

  const listed = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  const detected = (await listed.json()) as {
    candidates: Array<{ id: string }>;
  };
  const candidateId = detected.candidates[0]?.id;
  expect(candidateId).toBeTruthy();

  const dismissed = await app.request('/api/planning/recurrence/dismiss', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ candidateId }),
  });
  expect(dismissed.status).toBe(200);

  const after = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  expect(await after.json()).toEqual({ candidates: [] });

  const missing = await app.request('/api/planning/recurrence/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ candidateId }),
  });
  expect(missing.status).toBe(404);
});

test('unauthenticated and password-only recurrence requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/planning/recurrence');
  expect(listed.status).toBe(401);

  const registered = await signUp(
    app,
    `recurrence-totp-${Date.now()}@example.com`,
  );
  const passwordOnly = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(passwordOnly.status).toBe(403);
});

test('another user cannot read personal recurrence candidates', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `recurrence-owner-${Date.now()}@example.com`,
  );
  const accountId = await openFundedCash(app, cookies);
  await postExpense(app, cookies, accountId, '2026-01-10');
  await postExpense(app, cookies, accountId, '2026-02-10');
  await postExpense(app, cookies, accountId, '2026-03-10');

  const otherCookies = await enrolledCookies(
    app,
    `recurrence-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: otherCookies },
  });
  expect(other.status).toBe(200);
  expect(await other.json()).toEqual({ candidates: [] });
});

test('export includes dismissals and deletion removes them', async () => {
  const app = createTestApp();
  const email = `recurrence-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const accountId = await openFundedCash(app, cookies);
  await postExpense(app, cookies, accountId, '2026-01-10');
  await postExpense(app, cookies, accountId, '2026-02-10');
  await postExpense(app, cookies, accountId, '2026-03-10');
  const listed = await app.request('/api/planning/recurrence', {
    headers: { origin, cookie: cookies },
  });
  const detected = (await listed.json()) as {
    candidates: Array<{ id: string }>;
  };
  const dismissed = await app.request('/api/planning/recurrence/dismiss', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ candidateId: detected.candidates[0]?.id }),
  });
  expect(dismissed.status).toBe(200);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    recurrenceDismissals?: Array<{ groupKey: string }>;
  };
  expect(payload.recurrenceDismissals?.length).toBe(1);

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
    'SELECT count(*)::text AS count FROM recurrence_dismissal WHERE "userId" = $1',
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
});

test('a household viewer can read candidates and cannot accept or dismiss', async () => {
  const app = createTestApp();
  const ownerCookies = await enrolledCookies(
    app,
    `recurrence-hh-owner-${Date.now()}@example.com`,
  );
  const viewerEmail = `recurrence-hh-viewer-${Date.now()}@example.com`;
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

  const headers = {
    origin,
    cookie: ownerCookies,
    'x-monvra-workspace': household.id,
  };
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Household cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  const accountBody = (await account.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      date: '2026-01-01',
      kind: 'opening_balance',
      accountId: accountBody.id,
      amountMinor: 1000000,
      currency: 'LKR',
    }),
  });
  for (const date of ['2026-01-10', '2026-02-10', '2026-03-10']) {
    await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        date,
        kind: 'expense',
        accountId: accountBody.id,
        amountMinor: 250000,
        currency: 'LKR',
        payee: 'Dialog',
      }),
    });
  }

  const viewerHeaders = {
    origin,
    cookie: viewerCookies,
    'x-monvra-workspace': household.id,
  };
  const listed = await app.request('/api/planning/recurrence', {
    headers: viewerHeaders,
  });
  expect(listed.status).toBe(200);
  const detected = (await listed.json()) as {
    candidates: Array<{ id: string }>;
  };
  expect(detected.candidates).toHaveLength(1);

  const accept = await app.request('/api/planning/recurrence/accept', {
    method: 'POST',
    headers: { ...viewerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ candidateId: detected.candidates[0]?.id }),
  });
  const dismiss = await app.request('/api/planning/recurrence/dismiss', {
    method: 'POST',
    headers: { ...viewerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ candidateId: detected.candidates[0]?.id }),
  });
  expect(accept.status).toBe(403);
  expect(dismiss.status).toBe(403);
});
