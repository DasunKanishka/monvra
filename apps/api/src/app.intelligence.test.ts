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

async function createCategory(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  name: string,
): Promise<string> {
  const category = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name, kind: 'expense' }),
  });
  expect(category.status).toBe(200);
  return ((await category.json()) as { id: string }).id;
}

async function postExpense(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  accountId: string,
  payee: string,
  amountMinor: number,
): Promise<{ id: string; journalId: string; rawDescription: string }> {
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
      accountId,
      amountMinor,
      currency: 'LKR',
      payee,
    }),
  });
  expect(posted.status).toBe(200);
  const body = (await posted.json()) as { id: string; journalId: string };
  const stored = await pool.query<{ rawDescription: string }>(
    'SELECT "rawDescription" FROM "ledger_transaction" WHERE id = $1',
    [body.id],
  );
  return {
    id: body.id,
    journalId: body.journalId,
    rawDescription: stored.rows[0]?.rawDescription ?? '',
  };
}

test('unauthenticated intelligence requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/intelligence/merchants');
  const created = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ displayName: 'Corner stall' }),
  });
  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read intelligence records', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `intel-totp-${Date.now()}@example.com`);
  const listed = await app.request('/api/intelligence/merchants', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('creating a merchant and rule leaves posted categories and balances unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-rule-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const categoryId = await createCategory(app, cookies, 'Food');
  const posted = await postExpense(
    app,
    cookies,
    accountId,
    'Corner stall',
    2500,
  );
  expect(await cashBalance(app, cookies)).toBe(17500);

  const merchant = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ displayName: 'Corner stall' }),
  });
  expect(merchant.status).toBe(200);
  const merchantBody = (await merchant.json()) as { id: string };
  const alias = await app.request(
    `/api/intelligence/merchants/${merchantBody.id}/aliases`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ matchText: 'Corner stall' }),
    },
  );
  expect(alias.status).toBe(200);

  const rule = await app.request('/api/intelligence/rules', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      priority: 10,
      payeeContains: 'stall',
      uncategorised: true,
      merchantId: merchantBody.id,
      categoryId,
    }),
  });
  expect(rule.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(17500);

  const transactions = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const books = (await transactions.json()) as {
    transactions: Array<{ id: string; categoryId: string | null }>;
  };
  expect(
    books.transactions.find((row) => row.id === posted.id)?.categoryId,
  ).toBeNull();

  const suggestions = await app.request('/api/intelligence/suggestions', {
    headers: { origin, cookie: cookies },
  });
  expect(suggestions.status).toBe(200);
  const suggestionBody = (await suggestions.json()) as {
    suggestions: Array<{
      transactionId: string;
      suggestedMerchantId: string | null;
      suggestedCategoryId: string | null;
      rawDescription: string;
    }>;
  };
  expect(suggestionBody.suggestions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        transactionId: posted.id,
        suggestedMerchantId: merchantBody.id,
        suggestedCategoryId: categoryId,
      }),
    ]),
  );
  expect(
    books.transactions.find((row) => row.id === posted.id)?.categoryId,
  ).toBeNull();

  const otherCookies = await enrolledCookies(
    app,
    `intel-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/intelligence/merchants', {
    headers: { origin, cookie: otherCookies },
  });
  expect(await other.json()).toEqual({ merchants: [] });
});

test('accepting a merchant keeps the raw description and leaves the cash balance unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-merchant-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const posted = await postExpense(
    app,
    cookies,
    accountId,
    'POS CORNER STALL',
    2500,
  );
  const merchant = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ displayName: 'Corner stall' }),
  });
  const merchantBody = (await merchant.json()) as { id: string };
  const accepted = await app.request(
    `/api/intelligence/transactions/${posted.id}/merchant`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ merchantId: merchantBody.id }),
    },
  );
  expect(accepted.status).toBe(200);
  const acceptedBody = (await accepted.json()) as { rawDescription: string };
  expect(acceptedBody.rawDescription).toBe(posted.rawDescription);
  expect(await cashBalance(app, cookies)).toBe(17500);

  const today = todayOn();
  const period = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      startOn: `${today.slice(0, 7)}-01`,
      endOn: `${today.slice(0, 7)}-28`,
    }),
  });
  expect(period.status).toBe(200);
  const periodBody = (await period.json()) as { id: string };
  const watchlist = await app.request('/api/budget/watchlists', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Stall watch',
      payee: 'Corner stall',
      periodAmountMinor: 1000,
    }),
  });
  expect(watchlist.status).toBe(200);
  const summary = await app.request(`/api/budget/periods/${periodBody.id}`, {
    headers: { origin, cookie: cookies },
  });
  const summaryBody = (await summary.json()) as {
    watchlists: Array<{ totalMinor: number; breached: boolean }>;
  };
  expect(summaryBody.watchlists[0]?.totalMinor).toBe(2500);
  expect(summaryBody.watchlists[0]?.breached).toBe(true);
});

test('accepting a posted category writes a reclassification and leaves cash unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-reclass-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const categoryId = await createCategory(app, cookies, 'Food');
  const posted = await postExpense(
    app,
    cookies,
    accountId,
    'Corner stall',
    2500,
  );
  expect(await cashBalance(app, cookies)).toBe(17500);

  const today = todayOn();
  const period = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      startOn: `${today.slice(0, 7)}-01`,
      endOn: `${today.slice(0, 7)}-28`,
    }),
  });
  const periodBody = (await period.json()) as { id: string };
  await app.request('/api/budget/envelopes', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', categoryId }),
  });

  const accepted = await app.request(
    `/api/intelligence/transactions/${posted.id}/category`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ categoryId }),
    },
  );
  expect(accepted.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(17500);

  const transactions = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const books = (await transactions.json()) as {
    transactions: Array<{ id: string; categoryId: string | null }>;
  };
  expect(
    books.transactions.find((row) => row.id === posted.id)?.categoryId,
  ).toBe(categoryId);

  const original = await pool.query<{ status: string }>(
    'SELECT status FROM "journal_entry" WHERE id = $1',
    [posted.journalId],
  );
  expect(original.rows[0]?.status).toBe('posted');

  const summary = await app.request(`/api/budget/periods/${periodBody.id}`, {
    headers: { origin, cookie: cookies },
  });
  const summaryBody = (await summary.json()) as {
    envelopes: Array<{ spentMinor: number }>;
  };
  expect(summaryBody.envelopes[0]?.spentMinor).toBe(2500);

  const reversed = await app.request(
    `/api/ledger/transactions/${posted.id}/reverse`,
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
  const afterReverse = await app.request(
    `/api/intelligence/transactions/${posted.id}/category`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ categoryId }),
    },
  );
  expect(afterReverse.status).toBe(400);
});

test('import preview may suggest a category without posting it until the user keeps it', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-import-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const categoryId = await createCategory(app, cookies, 'Food');
  const merchant = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ displayName: 'Market' }),
  });
  const merchantBody = (await merchant.json()) as { id: string };
  await app.request(`/api/intelligence/merchants/${merchantBody.id}/aliases`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ matchText: 'Market' }),
  });
  const rule = await app.request('/api/intelligence/rules', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      priority: 5,
      descriptionContains: 'Market',
      uncategorised: true,
      categoryId,
      merchantId: merchantBody.id,
    }),
  });
  expect(rule.status).toBe(200);

  const csv = `Date,Amount,Description\n${todayOn()},-25.00,Market\n`;
  const preview = await app.request('/api/import/preview', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      accountId,
      parser: 'csv',
      contents: csv,
      mapping: {
        date: 'Date',
        amount: 'Amount',
        description: 'Description',
      },
    }),
  });
  expect(preview.status).toBe(200);
  const previewBody = (await preview.json()) as {
    id: string;
    lines: Array<{
      id: string;
      categoryId: string | null;
      suggestedCategoryId: string | null;
      suggestedMerchantId: string | null;
    }>;
  };
  expect(previewBody.lines[0]?.suggestedCategoryId).toBe(categoryId);
  expect(previewBody.lines[0]?.suggestedMerchantId).toBe(merchantBody.id);
  expect(previewBody.lines[0]?.categoryId).toBeNull();
  expect(await cashBalance(app, cookies)).toBe(20000);

  const kept = await app.request(
    `/api/import/lines/${previewBody.lines[0]!.id}/keep-suggestion`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ categoryId, merchantId: merchantBody.id }),
    },
  );
  expect(kept.status).toBe(200);

  const committed = await app.request(
    `/api/import/batches/${previewBody.id}/commit`,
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
  expect(await cashBalance(app, cookies)).toBe(17500);

  const transactions = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const books = (await transactions.json()) as {
    transactions: Array<{
      payee: string;
      categoryId: string | null;
      originalAmountMinor: number;
    }>;
  };
  const imported = books.transactions.find(
    (row) => row.payee === 'Market' && row.originalAmountMinor === 2500,
  );
  expect(imported?.categoryId).toBe(categoryId);
});

test('health score, insights, and assistant stay owner-scoped and calculated', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-reads-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const posted = await postExpense(
    app,
    cookies,
    accountId,
    'Corner stall',
    2500,
  );

  const score = await app.request('/api/intelligence/health-score', {
    headers: { origin, cookie: cookies },
  });
  expect(score.status).toBe(200);
  const scoreBody = (await score.json()) as {
    status: string;
    factors: Array<{ id: string; available: boolean }>;
    scoreBasisPoints: number | null;
  };
  expect(scoreBody.factors.map((factor) => factor.id)).toEqual([
    'savings_rate',
    'emergency_fund',
    'debt_to_income',
    'budget_adherence',
    'cash_flow_stability',
  ]);
  expect(JSON.stringify(scoreBody)).not.toMatch(/peer|population|national/i);

  const insights = await app.request('/api/intelligence/insights', {
    headers: { origin, cookie: cookies },
  });
  expect(insights.status).toBe(200);
  const insightBody = (await insights.json()) as {
    insights: Array<{ kind: string; recordIds: string[] }>;
  };
  expect(insightBody.insights).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'uncategorised_spend',
        recordIds: [posted.id],
      }),
    ]),
  );

  const assistant = await app.request('/api/intelligence/assistant', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ query: 'What is my safe to spend?' }),
  });
  expect(assistant.status).toBe(200);
  expect(await assistant.json()).toMatchObject({
    status: 'available',
    label: 'calculated',
    generative: 'unavailable',
  });
  expect(await cashBalance(app, cookies)).toBe(17500);

  const otherCookies = await enrolledCookies(
    app,
    `intel-reads-other-${Date.now()}@example.com`,
  );
  const otherScore = await app.request('/api/intelligence/health-score', {
    headers: { origin, cookie: otherCookies },
  });
  const otherBody = (await otherScore.json()) as { status: string };
  expect(otherBody.status).toBe('unavailable');
});

test('export includes intelligence records and deletion removes them', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-export-${Date.now()}@example.com`,
  );
  const merchant = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ displayName: 'Corner stall' }),
  });
  const merchantBody = (await merchant.json()) as { id: string };

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  const exportBody = (await exported.json()) as {
    merchants: unknown[];
  };
  expect(exportBody.merchants.length).toBe(1);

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
  const remaining = await pool.query('SELECT id FROM merchant WHERE id = $1', [
    merchantBody.id,
  ]);
  expect(remaining.rows).toEqual([]);
});

test('an enrolled user can create a payee-equals rule', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `intel-equals-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  const categoryId = await createCategory(app, cookies, 'Food');
  const posted = await postExpense(
    app,
    cookies,
    accountId,
    'Exact stall',
    2500,
  );
  await postExpense(app, cookies, accountId, 'Exact stall extra', 1000);

  const rule = await app.request('/api/intelligence/rules', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      priority: 8,
      payeeEquals: 'Exact stall',
      categoryId,
    }),
  });
  expect(rule.status).toBe(200);

  const listed = await app.request('/api/intelligence/rules', {
    headers: { origin, cookie: cookies },
  });
  const listedBody = (await listed.json()) as {
    rules: Array<{
      conditions: Array<{ kind: string; value?: string }>;
    }>;
  };
  expect(listedBody.rules[0]?.conditions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'payee_equals', value: 'Exact stall' }),
    ]),
  );

  const suggestions = await app.request('/api/intelligence/suggestions', {
    headers: { origin, cookie: cookies },
  });
  const suggestionBody = (await suggestions.json()) as {
    suggestions: Array<{ transactionId: string; payee: string }>;
  };
  expect(
    suggestionBody.suggestions.some((row) => row.transactionId === posted.id),
  ).toBe(true);
  expect(
    suggestionBody.suggestions.some((row) => row.payee === 'Exact stall extra'),
  ).toBe(false);
});
