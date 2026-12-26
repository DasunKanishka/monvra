import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { Workbook as ExcelWorkbook } from 'exceljs';
import { vi } from 'vitest';
import { readReportPdf } from './report-pdf-fixture.js';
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

const { Workbook } = createRequire(import.meta.url)('exceljs') as {
  Workbook: new () => ExcelWorkbook;
};

async function fixture() {
  const app = createTestApp();
  const email = `downloads-${randomUUID()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const userId = (
    await pool.query<{ id: string }>('SELECT id FROM "user" WHERE email = $1', [
      email,
    ])
  ).rows[0]!.id;
  const book = await openCashBook(app, cookies);
  const headers = { origin, cookie: cookies };
  const expense = await postTransaction(app, cookies, {
    date: '2026-12-02',
    kind: 'expense',
    accountId: book.accountId,
    categoryId: book.categoryId,
    amountMinor: 2500,
    currency: 'LKR',
    payee: 'Private payee',
    notes: 'Private notes',
  });
  await postTransaction(app, cookies, {
    date: '2026-12-03',
    kind: 'expense',
    accountId: book.accountId,
    amountMinor: 700,
    currency: 'LKR',
  });
  await postTransaction(app, cookies, {
    date: '2026-12-02',
    kind: 'income',
    accountId: book.accountId,
    amountMinor: 10000,
    currency: 'LKR',
  });
  const tagId = randomUUID();
  await pool.query(
    'INSERT INTO "tag" (id, "userId", "workspaceId", name) VALUES ($1,$2,$3,$4)',
    [tagId, userId, `personal-${userId}`, 'Weekly'],
  );
  await pool.query(
    'INSERT INTO "transaction_tag" ("transactionId", "tagId", "workspaceId") VALUES ($1,$2,$3)',
    [expense.id, tagId, `personal-${userId}`],
  );
  return { app, cookies, userId, book, headers, tagId };
}

async function content(response: Response, format: 'pdf' | 'xlsx') {
  expect(response.status).toBe(200);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (format === 'pdf') {
    return { text: readReportPdf(buffer).pages.join('\n'), summary: [] };
  }
  const workbook = new Workbook();
  await workbook.xlsx.load(
    buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
  );
  const all: unknown[][] = [];
  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) => all.push((row.values as unknown[]).slice(1)));
  }
  const summary: unknown[][] = [];
  workbook.getWorksheet('Summary')!.eachRow((row) => {
    summary.push((row.values as unknown[]).slice(1));
  });
  return { text: JSON.stringify(all), summary };
}

test('PDF and XLSX downloads require an enrolled session', async () => {
  const app = createTestApp();
  const registered = await signUp(
    app,
    `download-auth-${randomUUID()}@example.com`,
  );
  const fallback = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });
  for (const format of ['pdf', 'xlsx']) {
    expect((await app.request(`/api/reports/download.${format}`)).status).toBe(
      401,
    );
    expect(
      (await fallback.request(`/api/reports/download.${format}`)).status,
    ).toBe(401);
    expect(
      (
        await app.request(`/api/reports/download.${format}`, {
          headers: { origin, cookie: cookieHeader(registered) },
        })
      ).status,
    ).toBe(403);
  }
});

test('PDF and XLSX use every applied filter and leave books unchanged', async () => {
  const f = await fixture();
  const base = { fromOn: '2026-12-01', toOn: '2026-12-31' };
  const filters: Array<Record<string, string>> = [
    base,
    { fromOn: '2026-12-03', toOn: '2026-12-03' },
    { ...base, accountId: f.book.accountId },
    { ...base, categoryId: f.book.categoryId },
    { ...base, tagId: f.tagId },
    { ...base, accountId: 'unknown-account' },
  ];
  const counts = async () =>
    (
      await pool.query(
        `SELECT
          (SELECT count(*) FROM "journal_entry" WHERE "userId"=$1) AS journals,
          (SELECT count(*) FROM "audit_event" WHERE "userId"=$1) AS audits`,
        [f.userId],
      )
    ).rows;
  const before = await counts();
  const balance = await cashBalance(f.app, f.cookies);
  const logs = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    for (const filter of filters) {
      const query = new URLSearchParams(filter).toString();
      const overview = (await (
        await f.app.request(`/api/reports/overview?${query}`, {
          headers: f.headers,
        })
      ).json()) as {
        incomeMinor: number;
        expenseMinor: number;
        netMinor: number;
      };
      for (const format of ['pdf', 'xlsx'] as const) {
        const response = await f.app.request(
          `/api/reports/download.${format}?${query}`,
          { headers: f.headers },
        );
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('content-disposition')).toBe(
          `attachment; filename="monvra-report-${filter.fromOn}-to-${filter.toOn}.${format}"`,
        );
        expect(response.headers.get('content-type')).toContain(
          format === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        const result = await content(response, format);
        if (format === 'xlsx') {
          expect(result.summary).toContainEqual([
            'Income',
            overview.incomeMinor / 100,
            'LKR',
            overview.incomeMinor,
          ]);
          expect(result.summary).toContainEqual([
            'Expense',
            overview.expenseMinor / 100,
            'LKR',
            overview.expenseMinor,
          ]);
          expect(result.summary).toContainEqual([
            'Net',
            overview.netMinor / 100,
            'LKR',
            overview.netMinor,
          ]);
        } else {
          expect(result.text).toContain(
            `LKR ${(overview.expenseMinor / 100).toFixed(2)}`,
          );
        }
        expect(result.text).not.toContain('Private payee');
        expect(result.text).not.toContain('Private notes');
      }
    }
    const downloadLogs = logs.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => line.includes('report download'));
    expect(downloadLogs.length).toBe(filters.length * 2);
    for (const line of downloadLogs) {
      expect(Object.keys(JSON.parse(line) as object).sort()).toEqual([
        'durationMs',
        'format',
        'level',
        'message',
        'outcome',
      ]);
    }
  } finally {
    logs.mockRestore();
  }
  expect(await counts()).toEqual(before);
  expect(await cashBalance(f.app, f.cookies)).toBe(balance);
});

test('household members can download and removed members cannot', async () => {
  const owner = await fixture();
  const memberEmail = `download-member-${randomUUID()}@example.com`;
  const memberCookies = await enrolledCookies(owner.app, memberEmail);
  const memberId = (
    await pool.query<{ id: string }>('SELECT id FROM "user" WHERE email=$1', [
      memberEmail,
    ])
  ).rows[0]!.id;
  const household = randomUUID();
  await pool.query(
    `INSERT INTO "workspace" (id, kind, name, "ownerUserId") VALUES ($1,'household','Shared household',$2)`,
    [household, owner.userId],
  );
  await pool.query(
    `INSERT INTO "workspace_membership" (id,"workspaceId","userId",role) VALUES ($1,$2,$3,'owner')`,
    [randomUUID(), household, owner.userId],
  );

  const request = (format: string, cookies: string, query = '') =>
    owner.app.request(`/api/reports/download.${format}${query}`, {
      headers: { origin, cookie: cookies, 'x-monvra-workspace': household },
    });

  for (const format of ['pdf', 'xlsx'] as const) {
    expect((await request(format, memberCookies)).status).toBe(403);
    const own = await content(await request(format, owner.cookies), format);
    expect(own.text).toContain('Shared household');
  }
  await pool.query(
    `INSERT INTO "workspace_membership" (id,"workspaceId","userId",role) VALUES ($1,$2,$3,'viewer')`,
    [randomUUID(), household, memberId],
  );
  for (const role of ['viewer', 'editor', 'administrator']) {
    await pool.query(
      'UPDATE "workspace_membership" SET role=$1 WHERE "workspaceId"=$2 AND "userId"=$3',
      [role, household, memberId],
    );
    for (const format of ['pdf', 'xlsx'] as const) {
      const result = await content(
        await request(
          format,
          memberCookies,
          `?categoryId=${owner.book.categoryId}&accountId=${owner.book.accountId}&tagId=${owner.tagId}`,
        ),
        format,
      );
      expect(result.text).toContain('Shared household');
      expect(result.text).toContain('Unavailable category');
      expect(result.text).not.toContain('Food');
      expect(result.text).not.toContain('Weekly');
    }
  }
  await pool.query(
    'DELETE FROM "workspace_membership" WHERE "workspaceId"=$1 AND "userId"=$2',
    [household, memberId],
  );
  for (const format of ['pdf', 'xlsx']) {
    expect((await request(format, memberCookies)).status).toBe(403);
  }
});

test('invalid downloads and unsupported PDF characters return errors without files', async () => {
  const f = await fixture();
  for (const format of ['pdf', 'xlsx']) {
    for (const query of [
      'fromOn=2026-02-30&toOn=2026-03-01',
      'fromOn=2026-12-03&toOn=2026-12-01',
      'fromOn=2000-01-01&toOn=2026-12-01',
    ]) {
      const response = await f.app.request(
        `/api/reports/download.${format}?${query}`,
        { headers: f.headers },
      );
      expect(response.status).toBe(400);
      expect(response.headers.get('content-disposition')).toBeNull();
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  }
  await pool.query('UPDATE "workspace" SET name=$1 WHERE id=$2', [
    '旅行 😀',
    `personal-${f.userId}`,
  ]);
  const pdf = await f.app.request('/api/reports/download.pdf', {
    headers: f.headers,
  });
  expect(pdf.status).toBe(422);
  expect(pdf.headers.get('content-disposition')).toBeNull();
  expect(await pdf.text()).toContain('XLSX');
  const xlsx = await f.app.request('/api/reports/download.xlsx', {
    headers: f.headers,
  });
  expect((await content(xlsx, 'xlsx')).text).toContain('旅行 😀');

  const empty = await f.app.request(
    '/api/reports/download.pdf?fromOn=2020-01-01&toOn=2020-01-02',
    { headers: f.headers },
  );
  expect(empty.status).toBe(422);
  await pool.query('UPDATE "workspace" SET name=$1 WHERE id=$2', [
    'Personal',
    `personal-${f.userId}`,
  ]);
  for (const format of ['pdf', 'xlsx'] as const) {
    const result = await content(
      await f.app.request(
        '/api/reports/download.' +
          format +
          '?fromOn=2020-01-01&toOn=2020-01-02',
        { headers: f.headers },
      ),
      format,
    );
    expect(result.text).toContain(
      'No posted report figures for the applied filters.',
    );
  }
});
