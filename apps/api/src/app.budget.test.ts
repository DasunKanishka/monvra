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

test('unauthenticated budget requests fail closed', async () => {
  const app = createTestApp();
  const periods = await app.request('/api/budget/periods');
  const created = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      startOn: '2026-12-01',
      endOn: '2026-12-31',
    }),
  });

  expect(periods.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read budget periods', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `budget-totp-${Date.now()}@example.com`);
  const listed = await app.request('/api/budget/periods', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('an enrolled user can create a period and a mapped envelope without changing balances', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `budget-create-${Date.now()}@example.com`,
  );

  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  expect(account.status).toBe(200);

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
  const categoryBody = (await category.json()) as { id: string };

  const period = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      startOn: '2026-12-01',
      endOn: '2026-12-31',
    }),
  });
  expect(period.status).toBe(200);
  const periodBody = (await period.json()) as {
    id: string;
    currency: string;
    status: string;
  };
  expect(periodBody.currency).toBe('LKR');
  expect(periodBody.status).toBe('open');

  const envelope = await app.request('/api/budget/envelopes', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Food',
      categoryId: categoryBody.id,
    }),
  });
  expect(envelope.status).toBe(200);

  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const accountList = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(accountList.accounts[0]?.balanceMinor).toBe(0);

  const otherCookies = await enrolledCookies(
    app,
    `budget-other-${Date.now()}@example.com`,
  );
  const otherPeriods = await app.request('/api/budget/periods', {
    headers: { origin, cookie: otherCookies },
  });
  expect(await otherPeriods.json()).toEqual({ periods: [] });
});

async function createBudgetFixture(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
) {
  await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  const food = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  const transport = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Transport', kind: 'expense' }),
  });
  const foodBody = (await food.json()) as { id: string };
  const transportBody = (await transport.json()) as { id: string };
  const period = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ startOn: '2026-12-01', endOn: '2026-12-31' }),
  });
  const foodEnvelope = await app.request('/api/budget/envelopes', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', categoryId: foodBody.id }),
  });
  const transportEnvelope = await app.request('/api/budget/envelopes', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Transport', categoryId: transportBody.id }),
  });
  return {
    period: (await period.json()) as { id: string },
    food: (await foodEnvelope.json()) as { id: string },
    transport: (await transportEnvelope.json()) as { id: string },
  };
}

test('allocating and transferring envelopes uses integer amounts and leaves balances unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `budget-allocate-${Date.now()}@example.com`,
  );
  const fixture = await createBudgetFixture(app, cookies);

  const allocated = await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      envelopeId: fixture.food.id,
      allocatedMinor: 10000,
    }),
  });
  expect(allocated.status).toBe(200);

  const transferred = await app.request('/api/budget/transfers', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      fromEnvelopeId: fixture.food.id,
      toEnvelopeId: fixture.transport.id,
      amountMinor: 2500,
    }),
  });
  expect(transferred.status).toBe(200);

  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const accountList = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(accountList.accounts[0]?.balanceMinor).toBe(0);

  const floatRejected = await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      envelopeId: fixture.food.id,
      allocatedMinor: 10.5,
    }),
  });
  expect(floatRejected.status).toBe(400);
});

test('summary spent follows posted rows and converts foreign amounts only with a stored snapshot', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `budget-summary-${Date.now()}@example.com`,
  );
  const fixture = await createBudgetFixture(app, cookies);
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const cash = ((await accounts.json()) as { accounts: Array<{ id: string }> })
    .accounts[0]!;
  const categories = await app.request('/api/ledger/categories', {
    headers: { origin, cookie: cookies },
  });
  const foodCategory = (
    (await categories.json()) as {
      categories: Array<{ id: string; name: string }>;
    }
  ).categories.find((category) => category.name === 'Food')!;

  await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      envelopeId: fixture.food.id,
      allocatedMinor: 10000,
    }),
  });

  const income = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-10',
      kind: 'income',
      accountId: cash.id,
      amountMinor: 20000,
      currency: 'LKR',
    }),
  });
  expect(income.status).toBe(200);

  const expense = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-11',
      kind: 'expense',
      accountId: cash.id,
      categoryId: foodCategory.id,
      amountMinor: 2500,
      currency: 'LKR',
    }),
  });
  expect(expense.status).toBe(200);

  const summary = await app.request(
    `/api/budget/periods/${fixture.period.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(summary.status).toBe(200);
  const body = (await summary.json()) as {
    postedIncomeMinor: number;
    availableToAllocateMinor: number;
    envelopes: Array<{
      id: string;
      spentMinor: number;
      availableMinor: number;
    }>;
    unconverted: unknown[];
    safeToSpend: {
      postedIncomeMinor: number;
      allocatedMinor: number;
      unallocatedMinor: number;
      reservedMinor: number;
      planningCommitmentsMinor: number;
      planningPending: boolean;
      safeToSpendMinor: number;
    };
  };
  expect(body.postedIncomeMinor).toBe(20000);
  expect(body.availableToAllocateMinor).toBe(10000);
  const food = body.envelopes.find(
    (envelope) => envelope.id === fixture.food.id,
  );
  expect(food?.spentMinor).toBe(2500);
  expect(food?.availableMinor).toBe(7500);
  expect(body.unconverted).toEqual([]);
  expect(body.safeToSpend.postedIncomeMinor).toBe(20000);
  expect(body.safeToSpend.allocatedMinor).toBe(10000);
  expect(body.safeToSpend.unallocatedMinor).toBe(10000);
  expect(body.safeToSpend.planningCommitmentsMinor).toBe(0);
  expect(body.safeToSpend.planningPending).toBe(true);

  const usd = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'USD cash', kind: 'cash', currency: 'USD' }),
  });
  const usdAccount = (await usd.json()) as { id: string };
  const unconvertedPost = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-12',
      kind: 'expense',
      accountId: usdAccount.id,
      categoryId: foodCategory.id,
      amountMinor: 100,
      currency: 'USD',
    }),
  });
  expect(unconvertedPost.status).toBe(200);

  const missing = await app.request(
    `/api/budget/periods/${fixture.period.id}`,
    {
      headers: { origin, cookie: cookies },
    },
  );
  const missingBody = (await missing.json()) as {
    unconverted: Array<{ amountMinor: number; currency: string }>;
    envelopes: Array<{ id: string; spentMinor: number }>;
  };
  expect(missingBody.unconverted).toEqual([
    expect.objectContaining({ amountMinor: 100, currency: 'USD' }),
  ]);
  expect(
    missingBody.envelopes.find((envelope) => envelope.id === fixture.food.id)
      ?.spentMinor,
  ).toBe(2500);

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
      effectiveOn: '2026-12-01',
    }),
  });
  const convertedPost = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-13',
      kind: 'expense',
      accountId: usdAccount.id,
      categoryId: foodCategory.id,
      amountMinor: 100,
      currency: 'USD',
    }),
  });
  expect(convertedPost.status).toBe(200);

  const converted = await app.request(
    `/api/budget/periods/${fixture.period.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const convertedBody = (await converted.json()) as {
    envelopes: Array<{ id: string; spentMinor: number }>;
  };
  expect(
    convertedBody.envelopes.find((envelope) => envelope.id === fixture.food.id)
      ?.spentMinor,
  ).toBe(32500);
});

test('closing a period stores rollover and keeps the closed period reconstructable', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `budget-close-${Date.now()}@example.com`,
  );
  const fixture = await createBudgetFixture(app, cookies);
  await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      envelopeId: fixture.food.id,
      allocatedMinor: 10000,
    }),
  });

  const closed = await app.request(
    `/api/budget/periods/${fixture.period.id}/close`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(closed.status).toBe(200);

  const reconstructed = await app.request(
    `/api/budget/periods/${fixture.period.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const reconstructedBody = (await reconstructed.json()) as {
    period: { status: string };
    envelopes: Array<{ id: string; allocatedMinor: number }>;
  };
  expect(reconstructedBody.period.status).toBe('closed');
  expect(
    reconstructedBody.envelopes.find(
      (envelope) => envelope.id === fixture.food.id,
    )?.allocatedMinor,
  ).toBe(10000);

  const next = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ startOn: '2027-01-01', endOn: '2027-01-31' }),
  });
  expect(next.status).toBe(200);
  const nextBody = (await next.json()) as { id: string };
  const nextSummary = await app.request(`/api/budget/periods/${nextBody.id}`, {
    headers: { origin, cookie: cookies },
  });
  const nextSummaryBody = (await nextSummary.json()) as {
    envelopes: Array<{ id: string; rolloverMinor: number }>;
  };
  expect(
    nextSummaryBody.envelopes.find(
      (envelope) => envelope.id === fixture.food.id,
    )?.rolloverMinor,
  ).toBe(0);
});

test('tags, watchlists, excluded rows, and in-app alerts stay owner-scoped', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `budget-tags-${Date.now()}@example.com`,
  );
  const fixture = await createBudgetFixture(app, cookies);
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const cash = ((await accounts.json()) as { accounts: Array<{ id: string }> })
    .accounts[0]!;
  const categories = await app.request('/api/ledger/categories', {
    headers: { origin, cookie: cookies },
  });
  const foodCategory = (
    (await categories.json()) as {
      categories: Array<{ id: string; name: string }>;
    }
  ).categories.find((category) => category.name === 'Food')!;

  await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      envelopeId: fixture.food.id,
      allocatedMinor: 1000,
    }),
  });
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-11',
      kind: 'expense',
      accountId: cash.id,
      categoryId: foodCategory.id,
      amountMinor: 2500,
      currency: 'LKR',
      payee: 'Market Stall',
    }),
  });
  const postedBody = (await posted.json()) as { id: string };

  const tag = await app.request('/api/budget/tags', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'market' }),
  });
  expect(tag.status).toBe(200);
  const tagBody = (await tag.json()) as { id: string };
  const tagged = await app.request(
    `/api/budget/transactions/${postedBody.id}/tags`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ tagId: tagBody.id }),
    },
  );
  expect(tagged.status).toBe(200);

  const watchlist = await app.request('/api/budget/watchlists', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Market',
      tagId: tagBody.id,
      periodAmountMinor: 1000,
    }),
  });
  expect(watchlist.status).toBe(200);

  const summary = await app.request(
    `/api/budget/periods/${fixture.period.id}`,
    { headers: { origin, cookie: cookies } },
  );
  const summaryBody = (await summary.json()) as {
    envelopes: Array<{ id: string; availableMinor: number }>;
    alerts: Array<{ kind: string }>;
    watchlists: Array<{ totalMinor: number }>;
  };
  expect(
    summaryBody.envelopes.find((envelope) => envelope.id === fixture.food.id)
      ?.availableMinor,
  ).toBe(-1500);
  expect(
    summaryBody.alerts.some((alert) => alert.kind === 'envelope_overspend'),
  ).toBe(true);
  expect(
    summaryBody.alerts.some((alert) => alert.kind === 'watchlist_breach'),
  ).toBe(true);
  expect(summaryBody.watchlists[0]?.totalMinor).toBe(2500);

  const excluded = await app.request(
    `/api/ledger/transactions/${postedBody.id}/budget`,
    {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ excludedFromBudget: true }),
    },
  );
  expect(excluded.status).toBe(200);

  const after = await app.request(`/api/budget/periods/${fixture.period.id}`, {
    headers: { origin, cookie: cookies },
  });
  const afterBody = (await after.json()) as {
    envelopes: Array<{ id: string; availableMinor: number }>;
  };
  expect(
    afterBody.envelopes.find((envelope) => envelope.id === fixture.food.id)
      ?.availableMinor,
  ).toBe(1000);

  const accountsAfter = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  expect(
    (
      (await accountsAfter.json()) as {
        accounts: Array<{ balanceMinor: number }>;
      }
    ).accounts[0]?.balanceMinor,
  ).toBe(-2500);

  const otherCookies = await enrolledCookies(
    app,
    `budget-tags-other-${Date.now()}@example.com`,
  );
  const otherTags = await app.request('/api/budget/tags', {
    headers: { origin, cookie: otherCookies },
  });
  expect(await otherTags.json()).toEqual({ tags: [] });
});

test('account export includes budget records and deletion removes them', async () => {
  const app = createTestApp();
  const email = `budget-export-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const fixture = await createBudgetFixture(app, cookies);
  await app.request('/api/budget/allocations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      envelopeId: fixture.food.id,
      allocatedMinor: 10000,
    }),
  });
  await app.request('/api/budget/transfers', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      periodId: fixture.period.id,
      fromEnvelopeId: fixture.food.id,
      toEnvelopeId: fixture.transport.id,
      amountMinor: 1000,
    }),
  });
  await app.request('/api/budget/tags', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'market' }),
  });
  await app.request('/api/budget/watchlists', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Food watch',
      categoryId: (
        (await (
          await app.request('/api/ledger/categories', {
            headers: { origin, cookie: cookies },
          })
        ).json()) as { categories: Array<{ id: string }> }
      ).categories[0]?.id,
    }),
  });
  await app.request(`/api/budget/periods/${fixture.period.id}/close`, {
    method: 'POST',
    headers: { origin, cookie: cookies },
  });

  const otherEmail = `budget-export-other-${Date.now()}@example.com`;
  const otherCookies = await enrolledCookies(app, otherEmail);
  await createBudgetFixture(app, otherCookies);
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
    budgetPeriods?: Array<{ id: string }>;
    envelopes?: Array<{ id: string }>;
    budgetAllocations?: unknown[];
    tags?: unknown[];
    watchlists?: unknown[];
    auditEvents?: Array<{ action: string }>;
  };
  expect(payload.budgetPeriods?.length).toBeGreaterThan(0);
  expect(payload.envelopes?.length).toBeGreaterThan(0);
  expect(payload.budgetAllocations?.length).toBeGreaterThan(0);
  expect(payload.tags?.length).toBeGreaterThan(0);
  expect(payload.watchlists?.length).toBeGreaterThan(0);
  expect(
    payload.budgetPeriods?.some((period) => period.id === fixture.period.id),
  ).toBe(true);
  const otherPeriodIds = (
    await pool.query<{ id: string }>(
      'SELECT id FROM budget_period WHERE "userId" = $1',
      [otherUserId],
    )
  ).rows.map((row) => row.id);
  expect(
    payload.budgetPeriods?.some((period) => otherPeriodIds.includes(period.id)),
  ).toBe(false);
  expect(payload.auditEvents?.map((event) => event.action)).toEqual(
    expect.arrayContaining([
      'budget.allocate',
      'budget.transfer',
      'budget.period.close',
    ]),
  );

  const otherExport = await app.request('/api/account/export', {
    headers: { origin, cookie: otherCookies },
  });
  const otherPayload = (await otherExport.json()) as {
    budgetPeriods?: Array<{ id: string }>;
    tags?: unknown[];
  };
  expect(
    otherPayload.budgetPeriods?.some(
      (period) => period.id === fixture.period.id,
    ),
  ).toBe(false);
  expect(otherPayload.tags).toEqual([]);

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
        (SELECT count(*) FROM budget_period WHERE "userId" = $1) +
        (SELECT count(*) FROM envelope WHERE "userId" = $1) +
        (SELECT count(*) FROM tag WHERE "userId" = $1) +
        (SELECT count(*) FROM watchlist WHERE "userId" = $1)
      )::text AS count`,
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
  const otherRemaining = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM budget_period WHERE "userId" = $1',
    [otherUserId],
  );
  expect(Number(otherRemaining.rows[0]?.count)).toBeGreaterThan(0);
});
