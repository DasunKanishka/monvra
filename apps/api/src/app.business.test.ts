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

async function postIncome(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  accountId: string,
  amountMinor: number,
): Promise<string> {
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'income',
      accountId,
      amountMinor,
      currency: 'LKR',
      payee: 'Client',
    }),
  });
  expect(posted.status).toBe(200);
  const listed = await app.request('/api/ledger/transactions', {
    headers: { origin, cookie: cookies },
  });
  const body = (await listed.json()) as {
    transactions: Array<{
      id: string;
      kind: string;
      originalAmountMinor: number;
    }>;
  };
  const income = [...body.transactions]
    .reverse()
    .find(
      (row) => row.kind === 'income' && row.originalAmountMinor === amountMinor,
    );
  expect(income?.id).toBeTruthy();
  return income!.id;
}

test('unauthenticated business requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/business/profiles');
  const created = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ name: 'Studio' }),
  });
  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read business profiles', async () => {
  const app = createTestApp();
  const registered = await signUp(app, `biz-totp-${Date.now()}@example.com`);
  const listed = await app.request('/api/business/profiles', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('an enrolled user can invoice, leave cash unchanged, then link posted income', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `biz-invoice-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);
  expect(await cashBalance(app, cookies)).toBe(20000);

  const profile = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Studio' }),
  });
  expect(profile.status).toBe(200);
  const profileBody = (await profile.json()) as { id: string };

  const linked = await app.request(
    `/api/business/profiles/${profileBody.id}/accounts`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ financialAccountId: accountId }),
    },
  );
  expect(linked.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(20000);

  const cashFlowBefore = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  const safeBefore = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  expect(cashFlowBefore.status).toBe(200);
  expect(safeBefore.status).toBe(200);
  const cashFlowBeforeBody = (await cashFlowBefore.json()) as {
    startingSpendableMinor: number;
  };
  const safeBeforeBody = (await safeBefore.json()) as {
    unpaidBillsMinor: number;
    safeToSpendMinor: number;
  };
  expect(cashFlowBeforeBody.startingSpendableMinor).toBe(20000);

  const client = await app.request('/api/business/clients', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ businessId: profileBody.id, name: 'Acme' }),
  });
  expect(client.status).toBe(200);
  const clientBody = (await client.json()) as { id: string };

  const invoice = await app.request('/api/business/invoices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      businessId: profileBody.id,
      clientId: clientBody.id,
      issuedOn: todayOn(),
      lines: [{ description: 'December work', amountMinor: 10000 }],
    }),
  });
  expect(invoice.status).toBe(200);
  const invoiceBody = (await invoice.json()) as { id: string };
  expect(await cashBalance(app, cookies)).toBe(20000);

  const sent = await app.request(
    `/api/business/invoices/${invoiceBody.id}/send`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(sent.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(20000);

  const cash = await app.request(
    `/api/business/cash?businessId=${profileBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await cash.json()).toMatchObject({
    postedCashMinor: 20000,
    unpaidInvoiceMinor: 10000,
  });

  const cashFlow = await app.request('/api/planning/cash-flow', {
    headers: { origin, cookie: cookies },
  });
  expect(cashFlow.status).toBe(200);
  expect(
    ((await cashFlow.json()) as { startingSpendableMinor: number })
      .startingSpendableMinor,
  ).toBe(cashFlowBeforeBody.startingSpendableMinor);

  const safeToSpend = await app.request('/api/planning/safe-to-spend', {
    headers: { origin, cookie: cookies },
  });
  expect(safeToSpend.status).toBe(200);
  const safeBody = (await safeToSpend.json()) as {
    unpaidBillsMinor: number;
    safeToSpendMinor: number;
  };
  expect(safeBody.unpaidBillsMinor).toBe(safeBeforeBody.unpaidBillsMinor);
  expect(safeBody.safeToSpendMinor).toBe(safeBeforeBody.safeToSpendMinor);

  const mismatch = await app.request(
    `/api/business/invoices/${invoiceBody.id}/link`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        transactionId: await postIncome(app, cookies, accountId, 9000),
      }),
    },
  );
  expect(mismatch.status).toBe(400);

  const incomeId = await postIncome(app, cookies, accountId, 10000);
  expect(await cashBalance(app, cookies)).toBe(39000);
  const paid = await app.request(
    `/api/business/invoices/${invoiceBody.id}/link`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ transactionId: incomeId }),
    },
  );
  expect(paid.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(39000);

  const pnl = await app.request(
    `/api/business/pnl?businessId=${profileBody.id}&fromOn=2026-04-01&toOn=2027-03-31`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await pnl.json()).toMatchObject({
    incomeMinor: 19000,
    expenseMinor: 0,
    profitMinor: 19000,
  });

  const mileage = await app.request('/api/business/mileage', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      businessId: profileBody.id,
      tripOn: todayOn(),
      kilometres: '12.5',
      purpose: 'Client visit',
      rateMinorPerKilometre: 5000,
    }),
  });
  expect(mileage.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(39000);

  const taxMissing = await app.request(
    `/api/business/tax-estimate?businessId=${profileBody.id}&yearOfAssessment=2026/2027`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await taxMissing.json()).toMatchObject({ status: 'unavailable' });

  const table = await app.request('/api/business/tax-tables', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      jurisdiction: 'LK',
      yearOfAssessment: '2026/2027',
      effectiveOn: '2026-04-01',
      sourceCitation: 'user-entered IRD chart',
      personalReliefMinor: 1800000,
      bands: [{ thresholdMinor: 0, rateBps: 600 }],
    }),
  });
  expect(table.status).toBe(200);
  const tax = await app.request(
    `/api/business/tax-estimate?businessId=${profileBody.id}&yearOfAssessment=2026/2027`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await tax.json()).toMatchObject({
    status: 'available',
    label: 'estimate',
    taxMinor: 0,
  });

  const otherCookies = await enrolledCookies(
    app,
    `biz-other-${Date.now()}@example.com`,
  );
  const other = await app.request('/api/business/profiles', {
    headers: { origin, cookie: otherCookies },
  });
  expect(await other.json()).toEqual({ profiles: [] });

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  const exportBody = (await exported.json()) as {
    businessProfiles: unknown[];
    businessInvoices: unknown[];
  };
  expect(exportBody.businessProfiles.length).toBe(1);
  expect(exportBody.businessInvoices.length).toBe(1);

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
    'SELECT id FROM "business_profile" WHERE id = $1',
    [profileBody.id],
  );
  expect(remaining.rows).toEqual([]);
});

test('a reversed payment returns an invoice to sent and mileage links stay cash-neutral', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `biz-reverse-${Date.now()}@example.com`,
  );
  const accountId = await openCashBook(app, cookies);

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
    body: JSON.stringify({ financialAccountId: accountId }),
  });
  const client = await app.request('/api/business/clients', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ businessId: profileBody.id, name: 'Acme' }),
  });
  const clientBody = (await client.json()) as { id: string };
  const invoice = await app.request('/api/business/invoices', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      businessId: profileBody.id,
      clientId: clientBody.id,
      issuedOn: todayOn(),
      lines: [{ description: 'December work', amountMinor: 10000 }],
    }),
  });
  const invoiceBody = (await invoice.json()) as { id: string };
  await app.request(`/api/business/invoices/${invoiceBody.id}/send`, {
    method: 'POST',
    headers: { origin, cookie: cookies },
  });
  const incomeId = await postIncome(app, cookies, accountId, 10000);
  await app.request(`/api/business/invoices/${invoiceBody.id}/link`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ transactionId: incomeId }),
  });
  const reversed = await app.request(
    `/api/ledger/transactions/${incomeId}/reverse`,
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
  const invoices = await app.request(
    `/api/business/invoices?businessId=${profileBody.id}`,
    { headers: { origin, cookie: cookies } },
  );
  expect(await invoices.json()).toMatchObject({
    invoices: [{ id: invoiceBody.id, status: 'sent' }],
  });

  const mileage = await app.request('/api/business/mileage', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      businessId: profileBody.id,
      tripOn: todayOn(),
      kilometres: '12.5',
      purpose: 'Client visit',
      rateMinorPerKilometre: 5000,
    }),
  });
  const mileageBody = (await mileage.json()) as { id: string };
  const reimbursementId = await postIncome(app, cookies, accountId, 62500);
  const afterPost = await cashBalance(app, cookies);
  const linked = await app.request(
    `/api/business/mileage/${mileageBody.id}/link`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ transactionId: reimbursementId }),
    },
  );
  expect(linked.status).toBe(200);
  expect(await cashBalance(app, cookies)).toBe(afterPost);

  const otherCookies = await enrolledCookies(
    app,
    `biz-keep-${Date.now()}@example.com`,
  );
  const otherProfile = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: otherCookies,
    },
    body: JSON.stringify({ name: 'Other studio' }),
  });
  const otherBody = (await otherProfile.json()) as { id: string };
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
  const kept = await pool.query(
    'SELECT id FROM "business_profile" WHERE id = $1',
    [otherBody.id],
  );
  expect(kept.rows).toEqual([{ id: otherBody.id }]);
});
