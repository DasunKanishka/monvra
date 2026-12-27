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

function yesterdayOn(): string {
  const today = todayOn();
  const [year, month, day] = today.split('-').map(Number);
  const utc = Date.UTC(year!, month! - 1, day! - 1);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
  }).format(new Date(utc));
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
  return accountBody.id;
}

test('unauthenticated investment requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/investments/portfolios');
  const created = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      name: 'Brokerage',
      settlementAccountId: 'cash-1',
    }),
  });
  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read investment portfolios', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `invest-totp-${Date.now()}@example.com`);
  const listed = await app.request('/api/investments/portfolios', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('an enrolled user can buy, price, and sell without inventing quotes', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `invest-buy-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  expect(await cashBalance(app, cookies)).toBe(20000);

  const portfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Brokerage',
      settlementAccountId: accountId,
    }),
  });
  expect(portfolio.status).toBe(200);
  const portfolioBody = (await portfolio.json()) as { id: string };

  const security = await app.request('/api/investments/securities', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Example share', ticker: 'EXPL' }),
  });
  expect(security.status).toBe(200);
  const securityBody = (await security.json()) as { id: string };

  const emptyHoldings = await app.request(
    `/api/investments/holdings?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await emptyHoldings.json()).toMatchObject({ holdings: [] });

  const bought = await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'buy',
      tradeOn: todayOn(),
      quantity: '1',
      cashAmountMinor: 10000,
    }),
  });
  expect(bought.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(10000);

  const unvalued = await app.request(
    `/api/investments/holdings?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const unvaluedBody = (await unvalued.json()) as {
    settlementCashMinor: number;
    holdings: Array<{ status: string; remainingQuantityScale: number }>;
  };
  expect(unvaluedBody.settlementCashMinor).toBe(10000);
  expect(unvaluedBody.holdings[0]?.status).toBe('unvalued');
  expect(unvaluedBody.holdings[0]?.remainingQuantityScale).toBe(1_000_000);

  const priced = await app.request('/api/investments/prices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      securityId: securityBody.id,
      price: '120.00',
      effectiveOn: todayOn(),
    }),
  });
  expect(priced.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(10000);

  const valued = await app.request(
    `/api/investments/holdings?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const valuedBody = (await valued.json()) as {
    settlementCashMinor: number;
    holdings: Array<{ status: string; marketValueMinor: number }>;
  };
  expect(valuedBody.settlementCashMinor).toBe(10000);
  expect(valuedBody.holdings[0]?.status).toBe('valued');
  expect(valuedBody.holdings[0]?.marketValueMinor).toBe(12000);

  const preview = await app.request('/api/investments/prices/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      csv: 'ticker,effectiveOn,price\nUNKNOWN,2026-12-24,10.00\nEXPL,2026-12-24,121.00',
    }),
  });
  const previewBody = (await preview.json()) as {
    rows: Array<{ status: string; ticker: string }>;
  };
  expect(previewBody.rows[0]?.status).toBe('unknown_ticker');
  expect(previewBody.rows[1]?.status).toBe('ready');

  const oversell = await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'sell',
      tradeOn: todayOn(),
      quantity: '2',
      cashAmountMinor: 20000,
    }),
  });
  expect(oversell.status).toBe(400);
  expect(await cashBalance(app, cookies)).toBe(10000);

  const sold = await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'sell',
      tradeOn: todayOn(),
      quantity: '1',
      cashAmountMinor: 12000,
    }),
  });
  expect(sold.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(22000);

  const otherCookies = await enrolledCookies(
    app,
    `invest-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/investments/portfolios', {
    headers: { origin, cookie: otherCookies },
  });
  expect(await other.json()).toEqual({ portfolios: [] });

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  const exportBody = (await exported.json()) as {
    investmentPortfolios: unknown[];
    securities: unknown[];
  };
  expect(exportBody.investmentPortfolios.length).toBe(1);
  expect(exportBody.securities.length).toBe(1);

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
  const remaining = await pool.query(
    'SELECT id FROM "investment_portfolio" WHERE id = $1',
    [portfolioBody.id],
  );
  expect(remaining.rows).toEqual([]);
});

test('cash dividend and split keep quantity rules and cash-flow ignores market value', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `invest-div-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const portfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Brokerage',
      settlementAccountId: accountId,
    }),
  });
  const portfolioBody = (await portfolio.json()) as { id: string };
  const security = await app.request('/api/investments/securities', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Example share', ticker: 'DIV1' }),
  });
  const securityBody = (await security.json()) as { id: string };
  await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'buy',
      tradeOn: todayOn(),
      quantity: '1',
      cashAmountMinor: 10000,
    }),
  });
  const dividend = await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'dividend',
      tradeOn: todayOn(),
      cashAmountMinor: 500,
    }),
  });
  expect(dividend.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(10500);

  const split = await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'split',
      tradeOn: todayOn(),
      splitNumerator: 2,
      splitDenominator: 1,
    }),
  });
  expect(split.status).toBe(200);
  const holdings = await app.request(
    `/api/investments/holdings?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const holdingsBody = (await holdings.json()) as {
    holdings: Array<{
      remainingQuantityScale: number;
      remainingCostMinor: number;
    }>;
  };
  expect(holdingsBody.holdings[0]?.remainingQuantityScale).toBe(2_000_000);
  expect(holdingsBody.holdings[0]?.remainingCostMinor).toBe(10000);

  await app.request('/api/investments/prices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      securityId: securityBody.id,
      price: '60.00',
      effectiveOn: todayOn(),
    }),
  });
  const cashFlow = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const cashFlowBody = (await cashFlow.json()) as {
    startingSpendableMinor: number;
  };
  expect(cashFlowBody.startingSpendableMinor).toBe(10500);
});

test('returns use stored market values and stay unavailable without a price', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `invest-returns-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const portfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Brokerage',
      settlementAccountId: accountId,
    }),
  });
  const portfolioBody = (await portfolio.json()) as { id: string };
  const security = await app.request('/api/investments/securities', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Example share', ticker: 'RET1' }),
  });
  const securityBody = (await security.json()) as { id: string };
  await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'buy',
      tradeOn: yesterdayOn(),
      quantity: '1',
      cashAmountMinor: 10000,
    }),
  });

  const unpriced = await app.request(
    `/api/investments/returns?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await unpriced.json()).toEqual({
    twr: { status: 'unavailable' },
    mwr: { status: 'unavailable' },
  });

  await app.request('/api/investments/prices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      securityId: securityBody.id,
      price: '150.00',
      effectiveOn: yesterdayOn(),
    }),
  });
  const priced = await app.request(
    `/api/investments/returns?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const pricedBody = (await priced.json()) as {
    twr: { status: string; returnBps?: number };
    mwr: { status: string };
  };
  expect(pricedBody.twr).toEqual({ status: 'available', returnBps: 0 });
  expect(pricedBody.mwr.status).toBe('available');
});

test('foreign investment cash uses a journal FX snapshot and missing rates stay unconverted', async () => {
  const app = createTestApp();
  const email = `invest-fx-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const usdAccount = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'USD cash', kind: 'cash', currency: 'USD' }),
  });
  expect(usdAccount.status).toBe(200);
  const usdBody = (await usdAccount.json()) as { id: string };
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
      accountId: usdBody.id,
      amountMinor: 20000,
      currency: 'USD',
    }),
  });
  expect(opening.status).toBe(200);

  const portfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'USD brokerage',
      settlementAccountId: usdBody.id,
      quoteCurrency: 'USD',
    }),
  });
  expect(portfolio.status).toBe(200);
  const portfolioBody = (await portfolio.json()) as { id: string };
  const security = await app.request('/api/investments/securities', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'USD share',
      ticker: 'USDX',
      quoteCurrency: 'USD',
    }),
  });
  const securityBody = (await security.json()) as { id: string };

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

  const bought = await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      portfolioId: portfolioBody.id,
      securityId: securityBody.id,
      kind: 'buy',
      tradeOn: todayOn(),
      quantity: '1',
      cashAmountMinor: 10000,
    }),
  });
  expect(bought.status).toBe(200);
  const boughtBody = (await bought.json()) as { journalId: string };
  const snapshot = await pool.query<{ fxNumerator: string | null }>(
    'SELECT "fxNumerator"::text AS "fxNumerator" FROM "journal_entry" WHERE id = $1',
    [boughtBody.journalId],
  );
  expect(snapshot.rows[0]?.fxNumerator).toBe('300');

  await app.request('/api/investments/prices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      securityId: securityBody.id,
      price: '120.00',
      effectiveOn: todayOn(),
    }),
  });
  const converted = await app.request(
    `/api/investments/holdings?portfolioId=${portfolioBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const convertedBody = (await converted.json()) as {
    holdings: Array<{
      status: string;
      converted?: { status: string; amountMinor?: number; currency?: string };
    }>;
    allocation: { valuedTotalMinor: number };
  };
  expect(convertedBody.holdings[0]?.converted).toMatchObject({
    status: 'converted',
    amountMinor: 3600000,
    currency: 'LKR',
  });
  expect(convertedBody.allocation.valuedTotalMinor).toBe(3600000);

  const noRateCookies = await enrolledCookies(
    app,
    `invest-fx-missing-${Date.now()}@example.com`,
  );
  const otherUsd = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: noRateCookies,
    },
    body: JSON.stringify({ name: 'USD cash', kind: 'cash', currency: 'USD' }),
  });
  const otherUsdBody = (await otherUsd.json()) as { id: string };
  await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: noRateCookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: otherUsdBody.id,
      amountMinor: 20000,
      currency: 'USD',
    }),
  });
  const otherPortfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: noRateCookies,
    },
    body: JSON.stringify({
      name: 'USD brokerage',
      settlementAccountId: otherUsdBody.id,
      quoteCurrency: 'USD',
    }),
  });
  const otherPortfolioBody = (await otherPortfolio.json()) as { id: string };
  const otherSecurity = await app.request('/api/investments/securities', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: noRateCookies,
    },
    body: JSON.stringify({
      name: 'USD share',
      ticker: 'USDY',
      quoteCurrency: 'USD',
    }),
  });
  const otherSecurityBody = (await otherSecurity.json()) as { id: string };
  await app.request('/api/investments/trades', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: noRateCookies,
    },
    body: JSON.stringify({
      portfolioId: otherPortfolioBody.id,
      securityId: otherSecurityBody.id,
      kind: 'buy',
      tradeOn: todayOn(),
      quantity: '1',
      cashAmountMinor: 10000,
    }),
  });
  await app.request('/api/investments/prices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: noRateCookies,
    },
    body: JSON.stringify({
      securityId: otherSecurityBody.id,
      price: '120.00',
      effectiveOn: todayOn(),
    }),
  });
  const missing = await app.request(
    `/api/investments/holdings?portfolioId=${otherPortfolioBody.id}`,
    { headers: { origin, cookie: noRateCookies } },
  );
  const missingBody = (await missing.json()) as {
    holdings: Array<{ converted?: { status: string } }>;
    allocation: { valuedTotalMinor: number };
  };
  expect(missingBody.holdings[0]?.converted?.status).toBe('unconverted');
  expect(missingBody.allocation.valuedTotalMinor).toBe(0);
});
