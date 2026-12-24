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

test('unauthenticated ledger requests fail closed', async () => {
  const app = createTestApp();
  const accounts = await app.request('/api/ledger/accounts');
  const categories = await app.request('/api/ledger/categories');
  const created = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      name: 'Cash tin',
      kind: 'cash',
      currency: 'LKR',
    }),
  });

  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({
      date: '2026-12-23',
      kind: 'expense',
      accountId: 'missing',
      amountMinor: 250000,
      currency: 'LKR',
    }),
  });
  const listed = await app.request('/api/ledger/transactions');

  expect(accounts.status).toBe(401);
  expect(categories.status).toBe(401);
  expect(created.status).toBe(401);
  expect(posted.status).toBe(401);
  expect(listed.status).toBe(401);
});

test('password-only sessions cannot read or write ledger accounts', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `ledger-totp-${Date.now()}@example.com`);
  const cookies = cookieHeader(registered);
  const listed = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });

  expect(listed.status).toBe(403);
});

test('an enrolled user starts with empty books and zero derived balances', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ledger-empty-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const categories = await app.request('/api/ledger/categories', {
    headers: { origin, cookie: cookies },
  });

  expect(listed.status).toBe(200);
  expect(categories.status).toBe(200);
  expect(await listed.json()).toEqual({ accounts: [] });
  expect(await categories.json()).toEqual({ categories: [] });
});

test('an enrolled user can create bank, cash, and credit-card accounts', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ledger-accounts-${Date.now()}@example.com`,
  );

  for (const account of [
    { name: 'Everyday bank', kind: 'bank', currency: 'LKR' },
    { name: 'Cash tin', kind: 'cash', currency: 'LKR' },
    { name: 'Visa', kind: 'credit_card', currency: 'LKR' },
  ]) {
    const created = await app.request('/api/ledger/accounts', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify(account),
    });
    expect(created.status).toBe(200);
    const payload = (await created.json()) as {
      name: string;
      kind: string;
      currency: string;
      balanceMinor: number;
    };
    expect(payload).toMatchObject({
      ...account,
      balanceMinor: 0,
    });
  }

  const listed = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const payload = (await listed.json()) as {
    accounts: Array<{ name: string; balanceMinor: number }>;
  };
  expect(payload.accounts.map((account) => account.name).sort()).toEqual([
    'Cash tin',
    'Everyday bank',
    'Visa',
  ]);
  expect(payload.accounts.every((account) => account.balanceMinor === 0)).toBe(
    true,
  );
});

test('an enrolled user can create income and expense categories including a subcategory', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ledger-categories-${Date.now()}@example.com`,
  );

  const food = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  expect(food.status).toBe(200);
  const foodPayload = (await food.json()) as { id: string; name: string };

  const groceries = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      name: 'Groceries',
      kind: 'expense',
      parentId: foodPayload.id,
    }),
  });
  const salary = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Salary', kind: 'income' }),
  });

  expect(groceries.status).toBe(200);
  expect(salary.status).toBe(200);
  expect(await groceries.json()).toMatchObject({
    name: 'Groceries',
    kind: 'expense',
    parentId: foodPayload.id,
  });

  const listed = await app.request('/api/ledger/categories', {
    headers: { origin, cookie: cookies },
  });
  const payload = (await listed.json()) as {
    categories: Array<{ name: string }>;
  };
  expect(payload.categories.map((category) => category.name).sort()).toEqual([
    'Food',
    'Groceries',
    'Salary',
  ]);
});

test('one user cannot read another user accounts or categories', async () => {
  const app = createTestApp();
  const ownerCookies = await enrolledCookies(
    app,
    `ledger-owner-${Date.now()}@example.com`,
  );
  const otherCookies = await enrolledCookies(
    app,
    `ledger-other-${Date.now()}@example.com`,
  );

  await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({
      name: 'Owner cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Owner food', kind: 'expense' }),
  });

  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: otherCookies },
  });
  const categories = await app.request('/api/ledger/categories', {
    headers: { origin, cookie: otherCookies },
  });

  expect(await accounts.json()).toEqual({ accounts: [] });
  expect(await categories.json()).toEqual({ categories: [] });
});

test('first ledger use creates system accounts and no sample books', async () => {
  const app = createTestApp();
  const email = `ledger-system-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);

  await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = user.rows[0]?.id;
  expect(userId).toBeTruthy();

  const system = await pool.query<{ systemKey: string }>(
    'SELECT "systemKey" FROM "ledger_account" WHERE "userId" = $1 AND system = true ORDER BY "systemKey"',
    [userId],
  );
  expect(system.rows.map((row) => row.systemKey)).toEqual([
    'exchange_difference_expense',
    'exchange_difference_income',
    'fx_clearing',
    'opening_balance_equity',
    'uncategorised_expense',
    'uncategorised_income',
  ]);

  const books = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM "financial_account" WHERE "userId" = $1',
    [userId],
  );
  expect(books.rows[0]?.count).toBe('0');
});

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

test('an enrolled user can list posted transactions', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ledger-list-${Date.now()}@example.com`,
  );
  const empty = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  expect(empty.status).toBe(200);
  expect(await empty.json()).toEqual({ transactions: [] });

  const account = await createCashAccount(app, cookies);
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-23',
      kind: 'expense',
      accountId: account.id,
      amountMinor: 250000,
      currency: 'LKR',
      payee: 'Market',
    }),
  });
  expect(posted.status).toBe(200);

  const listed = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({
    transactions: [
      {
        kind: 'expense',
        originalAmountMinor: 250000,
        originalCurrency: 'LKR',
        payee: 'Market',
        reversed: false,
      },
    ],
  });
});

test('an enrolled user can post a refund that restores the derived balance', async () => {
  const app = createTestApp();
  const email = `ledger-refund-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const food = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  const foodId = ((await food.json()) as { id: string }).id;

  const expense = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    categoryId: foodId,
    amountMinor: 25000,
    currency: 'LKR',
    payee: 'Market',
  });
  expect(expense.status).toBe(200);

  const refund = await postTransaction(app, cookies, {
    date: '2026-12-24',
    kind: 'refund',
    accountId: account.id,
    categoryId: foodId,
    amountMinor: 25000,
    currency: 'LKR',
    payee: 'Market',
  });
  expect(refund.status).toBe(200);
  expect(await refund.json()).toMatchObject({
    kind: 'refund',
    originalAmountMinor: 25000,
    originalCurrency: 'LKR',
    balanceMinor: 0,
  });
});

test('an enrolled user can post same-currency income and expense', async () => {
  const app = createTestApp();
  const email = `ledger-post-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const food = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  const salary = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Salary', kind: 'income' }),
  });
  const foodId = ((await food.json()) as { id: string }).id;
  const salaryId = ((await salary.json()) as { id: string }).id;

  const income = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-23',
      kind: 'income',
      accountId: account.id,
      categoryId: salaryId,
      amountMinor: 500000,
      currency: 'LKR',
      payee: 'Employer',
    }),
  });
  const expense = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-23',
      kind: 'expense',
      accountId: account.id,
      categoryId: foodId,
      amountMinor: 250000,
      currency: 'LKR',
      payee: 'Market',
    }),
  });

  expect(income.status).toBe(200);
  expect(expense.status).toBe(200);
  expect(await income.json()).toMatchObject({
    kind: 'income',
    originalAmountMinor: 500000,
    originalCurrency: 'LKR',
    balanceMinor: 500000,
  });
  expect(await expense.json()).toMatchObject({
    kind: 'expense',
    originalAmountMinor: 250000,
    originalCurrency: 'LKR',
    balanceMinor: 250000,
  });

  const listed = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const payload = (await listed.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(payload.accounts[0]?.balanceMinor).toBe(250000);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const unbalanced = await pool.query(
    `SELECT j.id
     FROM journal_entry j
     JOIN posting p ON p."journalId" = j.id
     WHERE j."userId" = $1
     GROUP BY j.id, p.currency
     HAVING SUM(CASE WHEN p.direction = 'debit' THEN p."amountMinor" ELSE 0 END)
          <> SUM(CASE WHEN p.direction = 'credit' THEN p."amountMinor" ELSE 0 END)`,
    [user.rows[0]?.id],
  );
  expect(unbalanced.rows).toHaveLength(0);
});

test('uncategorised posts use the system uncategorised accounts', async () => {
  const app = createTestApp();
  const email = `ledger-uncat-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);

  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: '2026-12-23',
      kind: 'expense',
      accountId: account.id,
      amountMinor: 10000,
      currency: 'LKR',
    }),
  });
  expect(posted.status).toBe(200);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const postings = await pool.query<{ systemKey: string | null }>(
    `SELECT la."systemKey"
     FROM posting p
     JOIN ledger_account la ON la.id = p."ledgerAccountId"
     JOIN journal_entry j ON j.id = p."journalId"
     WHERE j."userId" = $1
     ORDER BY la."systemKey" NULLS LAST`,
    [user.rows[0]?.id],
  );
  expect(postings.rows.map((row) => row.systemKey)).toContain(
    'uncategorised_expense',
  );
});

test('a failed post leaves no partial journal or orphan postings', async () => {
  const app = createTestApp();
  const email = `ledger-rollback-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const food = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  const category = (await food.json()) as { id: string };

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = user.rows[0]?.id;
  expect(userId).toBeTruthy();
  const otherCookies = await enrolledCookies(
    app,
    `ledger-rollback-other-${Date.now()}@example.com`,
  );
  const otherAccount = await createCashAccount(app, otherCookies);

  await pool.query(`
    CREATE OR REPLACE FUNCTION fail_posting_insert() RETURNS trigger AS $$
    DECLARE
      owner_id text;
    BEGIN
      SELECT "userId" INTO owner_id FROM journal_entry WHERE id = NEW."journalId";
      IF owner_id = TG_ARGV[0] THEN
        RAISE EXCEPTION 'forced posting failure';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await pool.query('DROP TRIGGER IF EXISTS fail_posting_insert ON posting');
  await pool.query(
    `CREATE TRIGGER fail_posting_insert
     BEFORE INSERT ON posting
     FOR EACH ROW
     EXECUTE FUNCTION fail_posting_insert('${userId!.replaceAll("'", "''")}')`,
  );

  let failedStatus: number | undefined;
  try {
    const otherPosted = await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: otherCookies,
      },
      body: JSON.stringify({
        date: '2026-12-23',
        kind: 'expense',
        accountId: otherAccount.id,
        amountMinor: 1000,
        currency: 'LKR',
      }),
    });
    expect(otherPosted.status).toBe(200);

    const failed = await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        date: '2026-12-23',
        kind: 'expense',
        accountId: account.id,
        categoryId: category.id,
        amountMinor: 250000,
        currency: 'LKR',
      }),
    });
    failedStatus = failed.status;
  } finally {
    await pool.query('DROP TRIGGER IF EXISTS fail_posting_insert ON posting');
    await pool.query('DROP FUNCTION IF EXISTS fail_posting_insert()');
  }
  expect(failedStatus).toBeGreaterThanOrEqual(400);

  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM journal_entry WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  const postings = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count
     FROM posting p
     JOIN journal_entry j ON j.id = p."journalId"
     WHERE j."userId" = $1`,
    [user.rows[0]?.id],
  );
  expect(journals.rows[0]?.count).toBe('0');
  expect(postings.rows[0]?.count).toBe('0');
});

async function createAccount(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  account: {
    name: string;
    kind: 'bank' | 'cash' | 'credit_card';
    currency?: string;
  },
): Promise<{ id: string }> {
  const created = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      ...account,
      currency: account.currency ?? 'LKR',
    }),
  });
  expect(created.status).toBe(200);
  return (await created.json()) as { id: string };
}

async function postTransaction(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  body: Record<string, unknown>,
) {
  return app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify(body),
  });
}

async function listedBalances(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<Record<string, number>> {
  const listed = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const payload = (await listed.json()) as {
    accounts: Array<{ id: string; name: string; balanceMinor: number }>;
  };
  return Object.fromEntries(
    payload.accounts.map((account) => [account.name, account.balanceMinor]),
  );
}

async function incomeExpenseNet(userId: string): Promise<number> {
  const result = await pool.query<{ total: string }>(
    `SELECT COALESCE(SUM(
        CASE
          WHEN la.type = 'expense' AND p.direction = 'debit' THEN p."amountMinor"
          WHEN la.type = 'expense' AND p.direction = 'credit' THEN -p."amountMinor"
          WHEN la.type = 'income' AND p.direction = 'credit' THEN p."amountMinor"
          WHEN la.type = 'income' AND p.direction = 'debit' THEN -p."amountMinor"
          ELSE 0
        END
      ), 0)::text AS total
     FROM posting p
     JOIN journal_entry j ON j.id = p."journalId"
     JOIN ledger_account la ON la.id = p."ledgerAccountId"
     WHERE j."userId" = $1
       AND j.status = 'posted'
       AND la.type IN ('income', 'expense')`,
    [userId],
  );
  return Number(result.rows[0]?.total ?? '0');
}

test('transfers and card payments do not change income or expense totals', async () => {
  const app = createTestApp();
  const email = `ledger-move-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const cash = await createAccount(app, cookies, {
    name: 'Cash tin',
    kind: 'cash',
  });
  const bank = await createAccount(app, cookies, {
    name: 'Everyday bank',
    kind: 'bank',
  });
  const card = await createAccount(app, cookies, {
    name: 'Visa',
    kind: 'credit_card',
  });

  expect(
    (
      await postTransaction(app, cookies, {
        date: '2026-12-23',
        kind: 'opening_balance',
        accountId: cash.id,
        amountMinor: 100000,
        currency: 'LKR',
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await postTransaction(app, cookies, {
        date: '2026-12-23',
        kind: 'opening_balance',
        accountId: bank.id,
        amountMinor: 80000,
        currency: 'LKR',
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await postTransaction(app, cookies, {
        date: '2026-12-23',
        kind: 'opening_balance',
        accountId: card.id,
        amountMinor: 20000,
        currency: 'LKR',
      })
    ).status,
  ).toBe(200);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const userId = user.rows[0]?.id ?? '';
  const before = await incomeExpenseNet(userId);

  const transfer = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'transfer',
    fromAccountId: cash.id,
    toAccountId: bank.id,
    amountMinor: 30000,
    currency: 'LKR',
  });
  const payment = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'card_payment',
    fromAccountId: bank.id,
    cardAccountId: card.id,
    amountMinor: 15000,
    currency: 'LKR',
  });

  expect(transfer.status).toBe(200);
  expect(payment.status).toBe(200);
  expect(await incomeExpenseNet(userId)).toBe(before);
  expect(await listedBalances(app, cookies)).toEqual({
    'Cash tin': 70000,
    'Everyday bank': 95000,
    Visa: 5000,
  });
});

test('split lines must sum to the original amount and opening balances post against equity', async () => {
  const app = createTestApp();
  const email = `ledger-split-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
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
  const foodId = ((await food.json()) as { id: string }).id;
  const transportId = ((await transport.json()) as { id: string }).id;

  const mismatched = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    amountMinor: 10000,
    currency: 'LKR',
    splits: [
      { categoryId: foodId, amountMinor: 6000 },
      { categoryId: transportId, amountMinor: 3000 },
    ],
  });
  expect(mismatched.status).toBe(400);

  const split = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    amountMinor: 10000,
    currency: 'LKR',
    splits: [
      { categoryId: foodId, amountMinor: 6000 },
      { categoryId: transportId, amountMinor: 4000 },
    ],
  });
  expect(split.status).toBe(200);
  expect(await split.json()).toMatchObject({
    originalAmountMinor: 10000,
    originalCurrency: 'LKR',
  });

  const opening = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'opening_balance',
    accountId: account.id,
    amountMinor: 50000,
    currency: 'LKR',
  });
  expect(opening.status).toBe(200);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const equity = await pool.query<{ systemKey: string | null }>(
    `SELECT la."systemKey"
     FROM posting p
     JOIN ledger_account la ON la.id = p."ledgerAccountId"
     JOIN journal_entry j ON j.id = p."journalId"
     WHERE j."userId" = $1 AND j.source = 'opening_balance'`,
    [user.rows[0]?.id],
  );
  expect(equity.rows.map((row) => row.systemKey)).toContain(
    'opening_balance_equity',
  );
  expect((await listedBalances(app, cookies))['Cash tin']).toBe(40000);
});

test('reversing a posted transaction restores the derived balance and leaves the original journal immutable', async () => {
  const app = createTestApp();
  const email = `ledger-reverse-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const food = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  const foodId = ((await food.json()) as { id: string }).id;

  const posted = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    categoryId: foodId,
    amountMinor: 25000,
    currency: 'LKR',
    payee: 'Market',
  });
  expect(posted.status).toBe(200);
  const original = (await posted.json()) as {
    id: string;
    journalId: string;
    balanceMinor: number;
  };
  expect(original.balanceMinor).toBe(-25000);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const originalLines = await pool.query<{
    id: string;
    direction: string;
    amountMinor: string;
  }>(
    `SELECT id, direction, "amountMinor"::text AS "amountMinor"
     FROM posting WHERE "journalId" = $1 ORDER BY id`,
    [original.journalId],
  );

  const reversed = await app.request(
    `/api/ledger/transactions/${original.id}/reverse`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ date: '2026-12-24' }),
    },
  );
  expect(reversed.status).toBe(200);
  expect(await reversed.json()).toMatchObject({
    reversedTransactionId: original.id,
    balanceMinor: 0,
  });

  const afterLines = await pool.query<{
    id: string;
    direction: string;
    amountMinor: string;
  }>(
    `SELECT id, direction, "amountMinor"::text AS "amountMinor"
     FROM posting WHERE "journalId" = $1 ORDER BY id`,
    [original.journalId],
  );
  expect(afterLines.rows).toEqual(originalLines.rows);

  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM journal_entry WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  expect(journals.rows[0]?.count).toBe('2');
  expect((await listedBalances(app, cookies))['Cash tin']).toBe(0);

  const edited = await app.request(
    `/api/ledger/journals/${original.journalId}`,
    {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ memo: 'rewritten' }),
    },
  );
  expect(edited.status).toBeGreaterThanOrEqual(400);
  const memo = await pool.query<{ memo: string }>(
    'SELECT memo FROM journal_entry WHERE id = $1',
    [original.journalId],
  );
  expect(memo.rows[0]?.memo).not.toBe('rewritten');
});

test('cross-currency posting stores original amounts and an integer FX snapshot', async () => {
  const app = createTestApp();
  const email = `ledger-fx-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const usd = await createAccount(app, cookies, {
    name: 'USD cash',
    kind: 'cash',
    currency: 'USD',
  });
  const lkr = await createAccount(app, cookies, {
    name: 'LKR cash',
    kind: 'cash',
    currency: 'LKR',
  });
  const rate = await app.request('/api/fx/rates', {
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
  expect(rate.status).toBe(200);

  const posted = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'transfer',
    fromAccountId: usd.id,
    toAccountId: lkr.id,
    amountMinor: 1000,
    toAmountMinor: 305250,
    currency: 'USD',
  });
  expect(posted.status).toBe(200);
  expect(await posted.json()).toMatchObject({
    originalAmountMinor: 1000,
    originalCurrency: 'USD',
    destinationAmountMinor: 305250,
    destinationCurrency: 'LKR',
    fxNumerator: 1221,
    fxDenominator: 4,
    fxSource: 'manual',
    fxEffectiveOn: '2026-12-20',
  });

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const journal = await pool.query<{
    fxNumerator: string;
    fxDenominator: string;
    fxSource: string;
    fxEffectiveOn: string;
  }>(
    `SELECT "fxNumerator"::text AS "fxNumerator", "fxDenominator"::text AS "fxDenominator", "fxSource", "fxEffectiveOn"::text AS "fxEffectiveOn"
     FROM journal_entry WHERE "userId" = $1 AND source = 'transfer'`,
    [user.rows[0]?.id],
  );
  expect(journal.rows[0]).toMatchObject({
    fxNumerator: '1221',
    fxDenominator: '4',
    fxSource: 'manual',
  });
  expect(journal.rows[0]?.fxEffectiveOn.slice(0, 10)).toBe('2026-12-20');
});

test('a missing cross-currency rate fails closed', async () => {
  const app = createTestApp();
  const email = `ledger-fx-miss-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const usd = await createAccount(app, cookies, {
    name: 'USD cash',
    kind: 'cash',
    currency: 'USD',
  });
  const lkr = await createAccount(app, cookies, {
    name: 'LKR cash',
    kind: 'cash',
    currency: 'LKR',
  });

  const posted = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'transfer',
    fromAccountId: usd.id,
    toAccountId: lkr.id,
    amountMinor: 1000,
    toAmountMinor: 305250,
    currency: 'USD',
  });
  expect(posted.status).toBe(400);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM journal_entry WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  expect(journals.rows[0]?.count).toBe('0');
});

test('changing primary currency does not rewrite posted FX snapshots', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `ledger-fx-pref-${Date.now()}@example.com`,
  );
  const usd = await createAccount(app, cookies, {
    name: 'USD cash',
    kind: 'cash',
    currency: 'USD',
  });
  const lkr = await createAccount(app, cookies, {
    name: 'LKR cash',
    kind: 'cash',
    currency: 'LKR',
  });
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
      rate: '305.25',
      effectiveOn: '2026-12-20',
    }),
  });
  const posted = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'transfer',
    fromAccountId: usd.id,
    toAccountId: lkr.id,
    amountMinor: 1000,
    toAmountMinor: 305250,
    currency: 'USD',
  });
  expect(posted.status).toBe(200);
  const original = (await posted.json()) as { journalId: string };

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

  const snapshot = await pool.query<{
    fxNumerator: string;
    originalAmountMinor: string;
    originalCurrency: string;
  }>(
    `SELECT j."fxNumerator"::text AS "fxNumerator", t."originalAmountMinor"::text AS "originalAmountMinor", t."originalCurrency"
     FROM journal_entry j
     JOIN ledger_transaction t ON t."journalId" = j.id
     WHERE j.id = $1
     LIMIT 1`,
    [original.journalId],
  );
  expect(snapshot.rows[0]).toMatchObject({
    fxNumerator: '1221',
    originalAmountMinor: '1000',
    originalCurrency: 'USD',
  });
});

test('reconciliation finishes only when the cleared total matches the statement', async () => {
  const app = createTestApp();
  const email = `ledger-recon-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'opening_balance',
    accountId: account.id,
    amountMinor: 100000,
    currency: 'LKR',
  });
  const expense = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    amountMinor: 25000,
    currency: 'LKR',
    payee: 'Market',
  });
  const expenseId = ((await expense.json()) as { id: string }).id;
  const openingListed = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const openingId = (
    (await openingListed.json()) as {
      transactions: Array<{ id: string; kind: string }>;
    }
  ).transactions.find((item) => item.kind === 'opening_balance')?.id;

  const started = await app.request('/api/ledger/reconciliations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      accountId: account.id,
      statementDate: '2026-12-23',
      statementBalanceMinor: 75000,
      statementCurrency: 'LKR',
    }),
  });
  expect(started.status).toBe(200);
  const session = (await started.json()) as { id: string };

  const cleared = await app.request(
    `/api/ledger/reconciliations/${session.id}/clear`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ transactionIds: [openingId, expenseId] }),
    },
  );
  expect(cleared.status).toBe(200);

  const finished = await app.request(
    `/api/ledger/reconciliations/${session.id}/finish`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(finished.status).toBe(200);
  expect(await finished.json()).toMatchObject({
    status: 'finished',
    clearedTotalMinor: 75000,
    differenceMinor: 0,
  });
});

test('a reconciliation mismatch stays visible and invents no transaction', async () => {
  const app = createTestApp();
  const email = `ledger-recon-miss-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'opening_balance',
    accountId: account.id,
    amountMinor: 100000,
    currency: 'LKR',
  });

  const started = await app.request('/api/ledger/reconciliations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      accountId: account.id,
      statementDate: '2026-12-23',
      statementBalanceMinor: 90000,
      statementCurrency: 'LKR',
    }),
  });
  const session = (await started.json()) as { id: string };
  const listed = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const openingId = (
    (await listed.json()) as { transactions: Array<{ id: string }> }
  ).transactions[0]?.id;
  await app.request(`/api/ledger/reconciliations/${session.id}/clear`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ transactionIds: [openingId] }),
  });

  const finished = await app.request(
    `/api/ledger/reconciliations/${session.id}/finish`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(finished.status).toBe(400);
  const payload = (await finished.json()) as {
    error?: { code?: string };
    differenceMinor?: number;
  };
  expect(payload.error?.code ?? '').toMatch(/mismatch|invalid/);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const journals = await pool.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM journal_entry WHERE "userId" = $1',
    [user.rows[0]?.id],
  );
  expect(journals.rows[0]?.count).toBe('1');

  const sessionRow = await pool.query<{ status: string }>(
    'SELECT status FROM reconciliation_session WHERE id = $1',
    [session.id],
  );
  expect(sessionRow.rows[0]?.status).toBe('open');
});

test('ledger changes write audit events and export includes the owner books', async () => {
  const app = createTestApp();
  const email = `ledger-audit-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  const posted = await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    amountMinor: 25000,
    currency: 'LKR',
    payee: 'Market',
  });
  const postedBody = (await posted.json()) as { id: string };
  await app.request(`/api/ledger/transactions/${postedBody.id}/reverse`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ date: '2026-12-24' }),
  });
  const started = await app.request('/api/ledger/reconciliations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      accountId: account.id,
      statementDate: '2026-12-23',
      statementBalanceMinor: 0,
      statementCurrency: 'LKR',
    }),
  });
  const session = (await started.json()) as { id: string };
  const listed = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const transactionIds = (
    (await listed.json()) as { transactions: Array<{ id: string }> }
  ).transactions.map((item) => item.id);
  await app.request(`/api/ledger/reconciliations/${session.id}/clear`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ transactionIds }),
  });
  const finished = await app.request(
    `/api/ledger/reconciliations/${session.id}/finish`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(finished.status).toBe(200);

  const user = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE email = $1',
    [email],
  );
  const audits = await pool.query<{ action: string; entityType: string }>(
    'SELECT action, "entityType" FROM audit_event WHERE "userId" = $1 ORDER BY "createdAt"',
    [user.rows[0]?.id],
  );
  expect(audits.rows.map((row) => row.action)).toEqual(
    expect.arrayContaining([
      'account.create',
      'transaction.post',
      'transaction.reverse',
      'reconciliation.finish',
    ]),
  );

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    ledgerAccounts?: unknown[];
    financialAccounts?: unknown[];
    categories?: unknown[];
    journals?: unknown[];
    postings?: unknown[];
    transactions?: unknown[];
    reconciliationSessions?: unknown[];
    auditEvents?: unknown[];
  };
  expect(payload.financialAccounts?.length).toBeGreaterThan(0);
  expect(payload.ledgerAccounts?.length).toBeGreaterThan(0);
  expect(payload.journals?.length).toBeGreaterThan(0);
  expect(payload.postings?.length).toBeGreaterThan(0);
  expect(payload.transactions?.length).toBeGreaterThan(0);
  expect(payload.reconciliationSessions?.length).toBeGreaterThan(0);
  expect(payload.auditEvents?.length).toBeGreaterThan(0);
});

test('password-confirmed deletion removes ledger records', async () => {
  const app = createTestApp();
  const email = `ledger-delete-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const account = await createCashAccount(app, cookies);
  await postTransaction(app, cookies, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: account.id,
    amountMinor: 10000,
    currency: 'LKR',
  });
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
        (SELECT count(*) FROM financial_account WHERE "userId" = $1) +
        (SELECT count(*) FROM journal_entry WHERE "userId" = $1) +
        (SELECT count(*) FROM ledger_transaction WHERE "userId" = $1) +
        (SELECT count(*) FROM audit_event WHERE "userId" = $1)
      )::text AS count`,
    [userId],
  );
  expect(remaining.rows[0]?.count).toBe('0');
});
