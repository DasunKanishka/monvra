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

function addDays(dateOn: string, days: number): string {
  const year = Number(dateOn.slice(0, 4));
  const month = Number(dateOn.slice(5, 7));
  const day = Number(dateOn.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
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

test('unauthenticated planning requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/planning/bills');
  const created = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      name: 'Rent',
      expectedAmountMinor: 25000,
      cadence: 'monthly',
      nextDueOn: todayOn(),
    }),
  });
  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read planning bills', async () => {
  const app = createTestApp();
  const registered = await signUp(
    app,
    `planning-totp-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/planning/bills', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('an enrolled user can create a bill without changing balances', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-bill-${Date.now()}@example.com`,
  );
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
  const category = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Housing', kind: 'expense' }),
  });
  const categoryBody = (await category.json()) as { id: string };

  const created = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Rent',
      expectedAmountMinor: 25000,
      cadence: 'monthly',
      nextDueOn: todayOn(),
      categoryId: categoryBody.id,
      sourceAccountId: accountBody.id,
    }),
  });
  expect(created.status).toBe(200);
  const bill = (await created.json()) as {
    id: string;
    occurrences: Array<{ status: string; dueOn: string }>;
  };
  expect(bill.occurrences[0]?.status).toBe('unpaid');
  expect(bill.occurrences[0]?.dueOn).toBe(todayOn());
  expect(await cashBalance(app, cookies)).toBe(0);

  const otherCookies = await enrolledCookies(
    app,
    `planning-bill-other-${Date.now()}@example.com`,
  );
  const otherBills = await app.request('/api/planning/bills', {
    headers: { origin, cookie: otherCookies },
  });
  expect(await otherBills.json()).toEqual({ bills: [] });
});

test('linking a posted payment marks the occurrence paid and a reversal returns it to unpaid', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-link-${Date.now()}@example.com`,
  );
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  const accountBody = (await account.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: accountBody.id,
      amountMinor: 100000,
      currency: 'LKR',
    }),
  });
  const billResponse = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Internet',
      expectedAmountMinor: 5000,
      cadence: 'monthly',
      nextDueOn: todayOn(),
    }),
  });
  const bill = (await billResponse.json()) as {
    occurrences: Array<{ id: string; status: string }>;
  };
  const occurrenceId = bill.occurrences[0]!.id;
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: accountBody.id,
      amountMinor: 5000,
      currency: 'LKR',
    }),
  });
  expect(posted.status).toBe(200);
  const postedBody = (await posted.json()) as { id: string };
  const balanceAfterPost = await cashBalance(app, cookies);

  const linked = await app.request(
    `/api/planning/occurrences/${occurrenceId}/link`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ transactionId: postedBody.id }),
    },
  );
  expect(linked.status).toBe(200);
  expect(((await linked.json()) as { status: string }).status).toBe('paid');
  expect(await cashBalance(app, cookies)).toBe(balanceAfterPost);

  const reversed = await app.request(
    `/api/ledger/transactions/${postedBody.id}/reverse`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ date: todayOn() }),
    },
  );
  expect(reversed.status).toBe(200);
  const listed = await app.request('/api/planning/bills', {
    headers: { origin, cookie: cookies },
  });
  const bills = (await listed.json()) as {
    bills: Array<{ occurrences: Array<{ status: string }> }>;
  };
  expect(bills.bills[0]?.occurrences[0]?.status).toBe('unpaid');
});

test('an enrolled user can skip a bill occurrence without changing balances', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-skip-${Date.now()}@example.com`,
  );
  await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  const created = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Gym',
      expectedAmountMinor: 3000,
      cadence: 'monthly',
      nextDueOn: todayOn(),
    }),
  });
  const bill = (await created.json()) as {
    occurrences: Array<{ id: string }>;
  };
  const skipped = await app.request(
    `/api/planning/occurrences/${bill.occurrences[0]!.id}/skip`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(skipped.status).toBe(200);
  expect(((await skipped.json()) as { status: string }).status).toBe('skipped');
  expect(await cashBalance(app, cookies)).toBe(0);
});

test('an enrolled user can create a goal and link a posted contribution', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-goal-${Date.now()}@example.com`,
  );
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  const accountBody = (await account.json()) as { id: string };
  const created = await app.request('/api/planning/goals', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Emergency',
      targetAmountMinor: 100000,
      plannedContributionMinor: 10000,
    }),
  });
  expect(created.status).toBe(200);
  const goal = (await created.json()) as {
    id: string;
    progressMinor: number;
    plannedContributionMinor: number;
  };
  expect(goal.progressMinor).toBe(0);
  expect(goal.plannedContributionMinor).toBe(10000);
  expect(await cashBalance(app, cookies)).toBe(0);

  const income = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'income',
      accountId: accountBody.id,
      amountMinor: 4000,
      currency: 'LKR',
    }),
  });
  const incomeBody = (await income.json()) as { id: string };
  const linked = await app.request(
    `/api/planning/goals/${goal.id}/contributions`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ transactionId: incomeBody.id }),
    },
  );
  expect(linked.status).toBe(200);
  expect(
    ((await linked.json()) as { progressMinor: number }).progressMinor,
  ).toBe(4000);
});

test('an enrolled user can create a loan, read the schedule, and link a payment', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-loan-${Date.now()}@example.com`,
  );
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  const accountBody = (await account.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: accountBody.id,
      amountMinor: 200000,
      currency: 'LKR',
    }),
  });
  const created = await app.request('/api/planning/loans', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Scooter',
      principalMinor: 100000,
      rateNumerator: 12,
      rateDenominator: 100,
      paymentMinor: 30000,
      nextDueOn: todayOn(),
    }),
  });
  expect(created.status).toBe(200);
  const loan = (await created.json()) as {
    id: string;
    remainingPrincipalMinor: number;
    schedule: Array<{
      id: string;
      principalMinor: number;
      interestMinor: number;
    }>;
  };
  expect(loan.remainingPrincipalMinor).toBe(100000);
  expect(loan.schedule[0]?.interestMinor).toBe(1000);
  expect(loan.schedule[0]?.principalMinor).toBe(29000);

  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: accountBody.id,
      amountMinor: 30000,
      currency: 'LKR',
    }),
  });
  const postedBody = (await posted.json()) as { id: string };
  const linked = await app.request(
    `/api/planning/loan-payments/${loan.schedule[0]!.id}/link`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ transactionId: postedBody.id }),
    },
  );
  expect(linked.status).toBe(200);
  expect(
    ((await linked.json()) as { remainingPrincipalMinor: number })
      .remainingPrincipalMinor,
  ).toBe(71000);
});

test('cash-flow, reminders, and full safe-to-spend read owner planning rows', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-reads-${Date.now()}@example.com`,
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
  const card = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Card',
      kind: 'credit_card',
      currency: 'LKR',
    }),
  });
  const cardBody = (await card.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: cashBody.id,
      amountMinor: 100000,
      currency: 'LKR',
    }),
  });
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: cardBody.id,
      amountMinor: 15000,
      currency: 'LKR',
    }),
  });
  await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Power',
      expectedAmountMinor: 8000,
      cadence: 'monthly',
      nextDueOn: addDays(todayOn(), 3),
    }),
  });

  const cashFlow = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  expect(cashFlow.status).toBe(200);
  const projection = (await cashFlow.json()) as {
    startingSpendableMinor: number;
    cardLiabilityMinor: number;
    months: Array<{ projectedEndMinor: number }>;
  };
  expect(projection.startingSpendableMinor).toBe(100000);
  expect(projection.cardLiabilityMinor).toBe(15000);
  expect(projection.months[0]?.projectedEndMinor).toBe(92000);

  const reminders = await app.request('/api/planning/reminders', {
    headers: { origin, cookie: cookies },
  });
  expect(reminders.status).toBe(200);
  const reminderBody = (await reminders.json()) as {
    reminders: Array<{ kind: string }>;
  };
  expect(reminderBody.reminders[0]?.kind).toBe('due_soon');

  const safe = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  expect(safe.status).toBe(200);
  const safeBody = (await safe.json()) as {
    unpaidBillsMinor: number;
    planningPending: boolean;
    planningCommitmentsMinor: number;
  };
  expect(safeBody.unpaidBillsMinor).toBe(8000);
  expect(safeBody.planningPending).toBe(false);
  expect(safeBody.planningCommitmentsMinor).toBe(8000);
});

test('account export includes planning records and deletion removes them', async () => {
  const app = createTestApp();
  const email = `planning-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Water',
      expectedAmountMinor: 2000,
      cadence: 'monthly',
      nextDueOn: todayOn(),
    }),
  });
  await app.request('/api/planning/goals', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Laptop',
      targetAmountMinor: 50000,
      plannedContributionMinor: 5000,
    }),
  });
  await app.request('/api/planning/loans', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Family loan',
      principalMinor: 40000,
      rateNumerator: 0,
      rateDenominator: 1,
      paymentMinor: 10000,
      nextDueOn: todayOn(),
    }),
  });

  const otherEmail = `planning-export-other-${Date.now()}@example.com`;
  const otherCookies = await enrolledCookies(app, otherEmail);
  await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: otherCookies,
    },
    body: JSON.stringify({
      name: 'Other bill',
      expectedAmountMinor: 1000,
      cadence: 'weekly',
      nextDueOn: todayOn(),
    }),
  });
  const otherUser = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [otherEmail],
  );
  const otherUserId = otherUser.rows[0]?.id;

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    recurringBills?: Array<{ id: string; name: string }>;
    billOccurrences?: unknown[];
    savingsGoals?: unknown[];
    loans?: unknown[];
    loanPayments?: unknown[];
    auditEvents?: Array<{ action: string }>;
  };
  expect(payload.recurringBills?.some((bill) => bill.name === 'Water')).toBe(
    true,
  );
  expect(payload.billOccurrences?.length).toBeGreaterThan(0);
  expect(payload.savingsGoals?.length).toBeGreaterThan(0);
  expect(payload.loans?.length).toBeGreaterThan(0);
  expect(payload.loanPayments?.length).toBeGreaterThan(0);
  expect(payload.auditEvents?.map((event) => event.action)).toEqual(
    expect.arrayContaining([
      'planning.bill.create',
      'planning.goal.create',
      'planning.loan.create',
    ]),
  );
  const otherBillIds = (
    await pool.query<{ id: string }>(
      'SELECT id FROM recurring_bill WHERE "userId" = $1',
      [otherUserId],
    )
  ).rows.map((row) => row.id);
  expect(
    payload.recurringBills?.some((bill) => otherBillIds.includes(bill.id)),
  ).toBe(false);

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
        (SELECT count(*) FROM recurring_bill WHERE "userId" = $1) +
        (SELECT count(*) FROM savings_goal WHERE "userId" = $1) +
        (SELECT count(*) FROM loan WHERE "userId" = $1)
      )::text AS count`,
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
  const otherRemaining = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM recurring_bill WHERE "userId" = $1',
    [otherUserId],
  );
  expect(Number(otherRemaining.rows[0]?.count)).toBeGreaterThan(0);
});

test('cash-flow converts foreign posted cash only with a stored FX snapshot', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `planning-fx-${Date.now()}@example.com`,
  );
  const lkr = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'LKR cash', kind: 'cash', currency: 'LKR' }),
  });
  const lkrBody = (await lkr.json()) as { id: string };
  const usd = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'USD cash', kind: 'cash', currency: 'USD' }),
  });
  const usdBody = (await usd.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: lkrBody.id,
      amountMinor: 100000,
      currency: 'LKR',
    }),
  });
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: usdBody.id,
      amountMinor: 1000,
      currency: 'USD',
    }),
  });

  const missing = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  expect(missing.status).toBe(200);
  const missingBody = (await missing.json()) as {
    startingSpendableMinor: number;
    unconverted: Array<{ amountMinor: number; currency: string }>;
  };
  expect(missingBody.startingSpendableMinor).toBe(100000);
  expect(missingBody.unconverted).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ amountMinor: 1000, currency: 'USD' }),
    ]),
  );

  await app.request('/api/fx/rates', {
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
      effectiveOn: todayOn(),
    }),
  });
  const transferred = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'transfer',
      fromAccountId: lkrBody.id,
      toAccountId: usdBody.id,
      amountMinor: 30000,
      toAmountMinor: 100,
      currency: 'LKR',
    }),
  });
  expect(transferred.status).toBe(200);

  const converted = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  expect(converted.status).toBe(200);
  const convertedBody = (await converted.json()) as {
    startingSpendableMinor: number;
    unconverted: Array<{ amountMinor: number; currency: string }>;
  };
  expect(convertedBody.startingSpendableMinor).toBe(100000);
  expect(
    convertedBody.unconverted.some(
      (row) => row.amountMinor === 1000 && row.currency === 'USD',
    ),
  ).toBe(true);
  expect(
    convertedBody.unconverted.some(
      (row) => row.amountMinor === 100 && row.currency === 'USD',
    ),
  ).toBe(false);
});
