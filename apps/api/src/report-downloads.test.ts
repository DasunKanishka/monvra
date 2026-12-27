import { randomUUID } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  decimalAmount,
  loadReportDownload,
  validateReportDownloadRange,
} from './report-downloads.js';
import { buildOverviewReport } from './reporting.js';
import { ensurePersonalWorkspace } from './workspace-access.js';

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ??
    'postgres://monvra:monvra@127.0.0.1:5432/monvra',
});
const userId = randomUUID();
const otherId = randomUUID();
let workspaceId = '';
let otherWorkspaceId = '';

async function seed(user: string, workspace: string, label: string) {
  const ledger = `${user}-ledger`;
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, false)`,
    [user, label, `${user}@example.com`],
  );
  await ensurePersonalWorkspace(pool, user);
  await pool.query(
    `INSERT INTO "ledger_account" (id, "userId", name, type) VALUES ($1, $2, $3, 'asset')`,
    [ledger, user, label],
  );
  await pool.query(
    `INSERT INTO "financial_account" (id, "userId", name, kind, currency, "ledgerAccountId", archived, "workspaceId")
     VALUES ($1, $2, $3, 'cash', 'LKR', $4, true, $5)`,
    [`${user}-account`, user, `${label} cash`, ledger, workspace],
  );
  for (const suffix of ['a', 'b']) {
    await pool.query(
      `INSERT INTO "category" (id, "userId", name, kind, "ledgerAccountId", archived, "workspaceId")
       VALUES ($1, $2, $3, 'expense', $4, true, $5)`,
      [`${user}-${suffix}`, user, `${label} food`, ledger, workspace],
    );
  }
  await pool.query(
    `INSERT INTO "tag" (id, "userId", name, "workspaceId") VALUES ($1, $2, $3, $4)`,
    [`${user}-tag`, user, `${label} tag`, workspace],
  );
}

beforeAll(async () => {
  await migratePostgres(pool);
  workspaceId = `personal-${userId}`;
  otherWorkspaceId = `personal-${otherId}`;
  await seed(userId, workspaceId, 'Own');
  await seed(otherId, otherWorkspaceId, 'Foreign');
});

afterAll(async () => {
  await pool.query('DELETE FROM "workspace" WHERE "ownerUserId" = ANY($1)', [
    [userId, otherId],
  ]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1)', [
    [userId, otherId],
  ]);
  await pool.end();
});

async function load(query: Record<string, string> = {}) {
  const report = await buildOverviewReport(
    pool,
    userId,
    { fromOn: '2026-12-01', toOn: '2026-12-02', ...query },
    workspaceId,
  );
  if ('error' in report) throw new Error('Unexpected report error');
  return loadReportDownload(pool, userId, workspaceId, {
    ...report,
    categories: [
      { categoryId: `${userId}-a`, spentMinor: 100 },
      { categoryId: `${userId}-b`, spentMinor: 200 },
      { categoryId: `${otherId}-a`, spentMinor: 300 },
    ],
    unconverted: [
      {
        transactionId: 'private-transaction',
        amountMinor: 50,
        currency: 'JPY',
      },
    ],
  });
}

test('formats exact decimal amounts for each currency exponent', () => {
  expect(
    decimalAmount({ amountMinor: 125000, currency: 'LKR', minorUnit: 2 }),
  ).toBe('1250.00');
  expect(
    decimalAmount({ amountMinor: -5, currency: 'LKR', minorUnit: 2 }),
  ).toBe('-0.05');
  expect(
    decimalAmount({ amountMinor: 1234, currency: 'JPY', minorUnit: 0 }),
  ).toBe('1234');
  expect(
    decimalAmount({ amountMinor: -1234, currency: 'KWD', minorUnit: 3 }),
  ).toBe('-1.234');
  expect(
    decimalAmount({
      amountMinor: Number.MAX_SAFE_INTEGER,
      currency: 'LKR',
      minorUnit: 2,
    }),
  ).toBe('90071992547409.91');
});

test('validates calendar dates and the inclusive download range limit', () => {
  expect(validateReportDownloadRange('2026-12-01', '2026-12-01')).toBeNull();
  expect(validateReportDownloadRange('2024-02-29', '2024-02-29')).toBeNull();
  expect(validateReportDownloadRange('2026-02-29', '2026-03-01')).toMatch(
    /invalid/i,
  );
  expect(validateReportDownloadRange('bad', '2026-03-01')).toMatch(/invalid/i);
  expect(validateReportDownloadRange('2026-12-02', '2026-12-01')).toMatch(
    /invalid/i,
  );
  const start = Date.UTC(2020, 0, 1);
  const day = (offset: number) =>
    new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
  expect(validateReportDownloadRange('2020-01-01', day(3659))).toBeNull();
  expect(validateReportDownloadRange('2020-01-01', day(3660))).toMatch(
    /shorter/i,
  );
});

test('resolves archived names only within the authorised workspace', async () => {
  const own = await load({
    accountId: `${userId}-account`,
    categoryId: `${userId}-a`,
    tagId: `${userId}-tag`,
  });
  expect(own.filters).toEqual({
    account: 'Own cash',
    category: 'Own food',
    tag: 'Own tag',
  });
  expect(own.categories).toEqual([
    { name: 'Own food', spentMinor: 100 },
    { name: 'Own food', spentMinor: 200 },
    { name: 'Unavailable category', spentMinor: 300 },
  ]);
  expect(own.timeZone).toBe('Asia/Colombo');
  expect(own.minorUnits).toMatchObject({ LKR: 2, JPY: 0 });
  expect(own.unconverted).toEqual([{ amountMinor: 50, currency: 'JPY' }]);
  expect(own.workspaceName).toBeTruthy();

  const foreign = await load({
    accountId: `${otherId}-account`,
    categoryId: `${otherId}-a`,
    tagId: `${otherId}-tag`,
  });
  expect(foreign.filters).toEqual({
    account: 'Unavailable account',
    category: 'Unavailable category',
    tag: 'Unavailable tag',
  });
  expect(JSON.stringify(foreign)).not.toContain('Foreign');

  const all = await load();
  expect(all.filters).toEqual({
    account: 'All accounts',
    category: 'All categories',
    tag: 'All tags',
  });
});
