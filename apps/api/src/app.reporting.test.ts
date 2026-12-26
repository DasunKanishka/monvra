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

function currentMonth(): { fromOn: string; toOn: string } {
  const today = todayOn();
  const fromOn = `${today.slice(0, 7)}-01`;
  const end = new Date(`${fromOn}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  return { fromOn, toOn: end.toISOString().slice(0, 10) };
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

async function openCashBook(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<{ accountId: string; categoryId: string }> {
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
  const opening = await app.request('/api/ledger/transactions', {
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
      amountMinor: 20000,
      currency: 'LKR',
    }),
  });
  expect(opening.status).toBe(200);
  const category = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  expect(category.status).toBe(200);
  return {
    accountId: accountBody.id,
    categoryId: ((await category.json()) as { id: string }).id,
  };
}

async function postTransaction(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  body: Record<string, unknown>,
): Promise<{ id: string }> {
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(body),
  });
  expect(posted.status).toBe(200);
  return (await posted.json()) as { id: string };
}

test('unauthenticated reporting requests fail closed', async () => {
  const app = createTestApp();
  const overview = await app.request('/api/reports/overview');
  expect(overview.status).toBe(401);
});

test('password-only sessions cannot read reports', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `report-totp-${Date.now()}@example.com`);
  const overview = await app.request('/api/reports/overview', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(overview.status).toBe(403);
});

test('empty books return an honest empty report for the current month', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `report-empty-${Date.now()}@example.com`,
  );
  const month = currentMonth();
  const overview = await app.request('/api/reports/overview', {
    headers: { origin, cookie: cookies },
  });
  expect(overview.status).toBe(200);
  const body = (await overview.json()) as {
    fromOn: string;
    toOn: string;
    incomeMinor: number;
    expenseMinor: number;
    netMinor: number;
    empty: boolean;
    categories: unknown[];
  };
  expect(body.fromOn).toBe(month.fromOn);
  expect(body.toOn).toBe(month.toOn);
  expect(body.incomeMinor).toBe(0);
  expect(body.expenseMinor).toBe(0);
  expect(body.netMinor).toBe(0);
  expect(body.empty).toBe(true);
  expect(body.categories).toEqual([]);
});

test('a filtered LKR report matches posted books and leaves balances unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `report-lkr-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);
  await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'income',
    accountId: book.accountId,
    amountMinor: 10000,
    currency: 'LKR',
    payee: 'Wages',
  });
  const expense = await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'expense',
    accountId: book.accountId,
    categoryId: book.categoryId,
    amountMinor: 2500,
    currency: 'LKR',
    payee: 'Market',
  });
  await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'refund',
    accountId: book.accountId,
    categoryId: book.categoryId,
    amountMinor: 500,
    currency: 'LKR',
    payee: 'Market',
  });
  const before = await cashBalance(app, cookies);

  const overview = await app.request('/api/reports/overview', {
    headers: { origin, cookie: cookies },
  });
  expect(overview.status).toBe(200);
  const body = (await overview.json()) as {
    incomeMinor: number;
    expenseMinor: number;
    netMinor: number;
    empty: boolean;
    categories: Array<{ categoryId: string; spentMinor: number }>;
    uncategorisedMinor: number;
    heatmap: Array<{ on: string; expenseMinor: number }>;
    comparison: {
      currentMinor: number;
      previousMinor: number;
      deltaMinor: number;
    };
  };
  expect(body.incomeMinor).toBe(10000);
  expect(body.expenseMinor).toBe(2000);
  expect(body.netMinor).toBe(8000);
  expect(body.empty).toBe(false);
  expect(body.categories).toEqual([
    { categoryId: book.categoryId, spentMinor: 2000 },
  ]);
  expect(body.uncategorisedMinor).toBe(0);
  expect(
    body.heatmap.some(
      (cell) => cell.on === todayOn() && cell.expenseMinor === 2000,
    ),
  ).toBe(true);
  expect(body.comparison.currentMinor).toBe(2000);
  expect(body.comparison.deltaMinor).toBe(
    body.comparison.currentMinor - body.comparison.previousMinor,
  );
  expect(await cashBalance(app, cookies)).toBe(before);

  await pool.query(
    'UPDATE "ledger_transaction" SET "excludedFromReport" = true WHERE id = $1',
    [expense.id],
  );
  const excluded = await app.request('/api/reports/overview', {
    headers: { origin, cookie: cookies },
  });
  const excludedBody = (await excluded.json()) as { expenseMinor: number };
  expect(excludedBody.expenseMinor).toBe(-500);

  const otherCookies = await enrolledCookies(
    app,
    `report-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/reports/overview', {
    headers: { origin, cookie: otherCookies },
  });
  const otherBody = (await other.json()) as {
    expenseMinor: number;
    empty: boolean;
  };
  expect(otherBody.expenseMinor).toBe(0);
  expect(otherBody.empty).toBe(true);
});

test('budget, cash, investment, and business reports reuse module figures or stay unavailable', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `report-modules-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);

  const missingBudget = await app.request('/api/reports/budget', {
    headers: { origin, cookie: cookies },
  });
  expect(missingBudget.status).toBe(200);
  expect(await missingBudget.json()).toMatchObject({ status: 'unavailable' });

  const missingInvestments = await app.request('/api/reports/investments', {
    headers: { origin, cookie: cookies },
  });
  expect(await missingInvestments.json()).toMatchObject({
    status: 'unavailable',
  });

  const missingBusiness = await app.request('/api/reports/business', {
    headers: { origin, cookie: cookies },
  });
  expect(await missingBusiness.json()).toMatchObject({ status: 'unavailable' });

  const period = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ startOn: '2026-12-01', endOn: '2026-12-31' }),
  });
  expect(period.status).toBe(200);
  const periodBody = (await period.json()) as { id: string };
  const envelope = await app.request('/api/budget/envelopes', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', categoryId: book.categoryId }),
  });
  const envelopeBody = (await envelope.json()) as { id: string };
  await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: periodBody.id,
      envelopeId: envelopeBody.id,
      allocatedMinor: 5000,
    }),
  });
  await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'expense',
    accountId: book.accountId,
    categoryId: book.categoryId,
    amountMinor: 2500,
    currency: 'LKR',
    payee: 'Market',
  });

  const budgetSummary = await app.request(
    `/api/budget/periods/${periodBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const budgetBody = (await budgetSummary.json()) as {
    envelopes: Array<{
      allocatedMinor: number;
      spentMinor: number;
      availableMinor: number;
    }>;
  };
  const budgetReport = await app.request(
    `/api/reports/budget?periodId=${periodBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(budgetReport.status).toBe(200);
  const budgetReportBody = (await budgetReport.json()) as {
    status: string;
    envelopes: Array<{
      allocatedMinor: number;
      spentMinor: number;
      remainingMinor: number;
    }>;
  };
  expect(budgetReportBody.status).toBe('available');
  expect(budgetReportBody.envelopes[0]?.allocatedMinor).toBe(
    budgetBody.envelopes[0]?.allocatedMinor,
  );
  expect(budgetReportBody.envelopes[0]?.spentMinor).toBe(
    budgetBody.envelopes[0]?.spentMinor,
  );
  expect(budgetReportBody.envelopes[0]?.remainingMinor).toBe(
    budgetBody.envelopes[0]?.availableMinor,
  );

  const cashFlow = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const cashFlowBody = (await cashFlow.json()) as {
    startingSpendableMinor: number;
    postedCashAndBank: Array<{ accountId: string; balanceMinor: number }>;
  };
  const cashReport = await app.request('/api/reports/cash', {
    headers: { origin, cookie: cookies },
  });
  expect(cashReport.status).toBe(200);
  const cashReportBody = (await cashReport.json()) as {
    postedCashAndBank: Array<{ accountId: string; balanceMinor: number }>;
    projectedCash: { startingSpendableMinor: number };
  };
  expect(cashReportBody.postedCashAndBank).toEqual(
    cashFlowBody.postedCashAndBank,
  );
  expect(cashReportBody.projectedCash.startingSpendableMinor).toBe(
    cashFlowBody.startingSpendableMinor,
  );

  const portfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Brokerage',
      settlementAccountId: book.accountId,
    }),
  });
  const portfolioBody = (await portfolio.json()) as { id: string };
  const holdings = await app.request(
    `/api/investments/holdings?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const holdingsBody = (await holdings.json()) as { allocation: unknown };
  const returns = await app.request(
    `/api/investments/returns?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const returnsBody = await returns.json();
  const investmentReport = await app.request(
    `/api/reports/investments?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(investmentReport.status).toBe(200);
  const investmentBody = (await investmentReport.json()) as {
    status: string;
    allocation: unknown;
    twr: unknown;
    mwr: unknown;
    marketValueDistinctFromPostedCash: boolean;
  };
  expect(investmentBody.status).toBe('available');
  expect(investmentBody.allocation).toEqual(holdingsBody.allocation);
  expect(investmentBody.twr).toEqual((returnsBody as { twr: unknown }).twr);
  expect(investmentBody.mwr).toEqual((returnsBody as { mwr: unknown }).mwr);
  expect(investmentBody.marketValueDistinctFromPostedCash).toBe(true);

  const profile = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Studio' }),
  });
  const profileBody = (await profile.json()) as { id: string };
  await app.request(`/api/business/profiles/${profileBody.id}/accounts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ financialAccountId: book.accountId }),
  });
  const month = currentMonth();
  const pnl = await app.request(
    `/api/business/pnl?businessId=${profileBody.id}&fromOn=${month.fromOn}&toOn=${month.toOn}`,
    { headers: { origin, cookie: cookies } },
  );
  const pnlBody = await pnl.json();
  const businessReport = await app.request(
    `/api/reports/business?businessId=${profileBody.id}&fromOn=${month.fromOn}&toOn=${month.toOn}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(businessReport.status).toBe(200);
  expect(await businessReport.json()).toMatchObject({
    status: 'available',
    pnl: pnlBody,
    profitDistinctFromPostedCash: true,
  });
});

test('a missing FX snapshot lists the amount as unconverted and omits it from converted totals', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `report-fx-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);
  await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'expense',
    accountId: book.accountId,
    categoryId: book.categoryId,
    amountMinor: 2500,
    currency: 'LKR',
    payee: 'Market',
  });
  const usd = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'USD cash', kind: 'cash', currency: 'USD' }),
  });
  expect(usd.status).toBe(200);
  const usdAccount = (await usd.json()) as { id: string };
  await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'expense',
    accountId: usdAccount.id,
    categoryId: book.categoryId,
    amountMinor: 100,
    currency: 'USD',
    payee: 'Airport',
  });

  const overview = await app.request('/api/reports/overview', {
    headers: { origin, cookie: cookies },
  });
  expect(overview.status).toBe(200);
  const body = (await overview.json()) as {
    expenseMinor: number;
    unconverted: Array<{ amountMinor: number; currency: string }>;
  };
  expect(body.expenseMinor).toBe(2500);
  expect(body.unconverted).toEqual([
    expect.objectContaining({ amountMinor: 100, currency: 'USD' }),
  ]);

  const previousMonth = await app.request(
    '/api/reports/overview?fromOn=2020-01-01&toOn=2020-01-31',
    { headers: { origin, cookie: cookies } },
  );
  const previousBody = (await previousMonth.json()) as {
    unconverted: unknown[];
    empty: boolean;
  };
  expect(previousBody.unconverted).toEqual([]);
  expect(previousBody.empty).toBe(true);

  const csv = await app.request('/api/reports/download.csv', {
    headers: { origin, cookie: cookies },
  });
  expect(await csv.text()).toContain('unconverted:USD');
});

test('CSV and JSON downloads contain the filtered figures and leave balances unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `report-download-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);
  await postTransaction(app, cookies, {
    date: todayOn(),
    kind: 'expense',
    accountId: book.accountId,
    categoryId: book.categoryId,
    amountMinor: 2500,
    currency: 'LKR',
    payee: 'Market',
  });
  const before = await cashBalance(app, cookies);

  const jsonDownload = await app.request('/api/reports/download.json', {
    headers: { origin, cookie: cookies },
  });
  expect(jsonDownload.status).toBe(200);
  const jsonBody = (await jsonDownload.json()) as { expenseMinor: number };
  expect(jsonBody.expenseMinor).toBe(2500);

  const csvDownload = await app.request('/api/reports/download.csv', {
    headers: { origin, cookie: cookies },
  });
  expect(csvDownload.status).toBe(200);
  expect(csvDownload.headers.get('content-type')).toMatch(/text\/csv/);
  const csv = await csvDownload.text();
  expect(csv).toContain('expenseMinor');
  expect(csv).toContain('2500');
  expect(await cashBalance(app, cookies)).toBe(before);

  const otherCookies = await enrolledCookies(
    app,
    `report-download-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/reports/download.json', {
    headers: { origin, cookie: otherCookies },
  });
  const otherBody = (await other.json()) as { expenseMinor: number };
  expect(otherBody.expenseMinor).toBe(0);
});

test('combined report loads all views in one limited request', async () => {
  const app = createTestApp();
  const email = `combined-report-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  await openCashBook(app, cookies);

  expect((await app.request('/api/reports/dashboard')).status).toBe(401);

  const response = await app.request('/api/reports/dashboard', {
    headers: { origin, cookie: cookies },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as Record<
    string,
    { status: number; body: unknown }
  >;
  for (const name of [
    'overview',
    'budget',
    'cash',
    'investments',
    'business',
  ]) {
    const individual = await app.request(`/api/reports/${name}`, {
      headers: { origin, cookie: cookies },
    });
    expect(body[name]).toEqual({
      status: individual.status,
      body: await individual.json(),
    });
  }

  const usage = await pool.query<{ count: number }>(
    `SELECT limits.count FROM operation_rate_limit limits
     JOIN "user" u ON u.id = limits."userId" WHERE u.email = $1`,
    [email],
  );
  expect(usage.rows[0]?.count).toBe(6);

  const forbidden = await app.request('/api/reports/dashboard', {
    headers: {
      origin,
      cookie: cookies,
      'x-monvra-workspace': 'unavailable-workspace',
    },
  });
  expect(forbidden.status).toBe(403);

  const invalid = await app.request(
    '/api/reports/dashboard?fromOn=2026-12-31&toOn=2026-12-01',
    { headers: { origin, cookie: cookies } },
  );
  expect(invalid.status).toBe(400);
});
