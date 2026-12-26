import { createHmac } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const password = 'correct-horse-battery';
const csv = 'Date,Amount,Description\n2026-12-23,-25.00,Market\n';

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

async function enrollFromRegister(page: Page, email: string): Promise<void> {
  await page.goto('/');
  const register = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Create an account' }),
  });
  await register.getByLabel('Name').fill('Owner');
  await register.getByLabel('Email').fill(email);
  await register.getByLabel('Password').fill(password);
  await register.getByRole('button', { name: 'Create account' }).click();

  const enrollHeading = page.getByRole('heading', {
    name: 'Enroll an authenticator',
  });
  try {
    await expect(enrollHeading).toBeVisible({ timeout: 4000 });
  } catch {
    await page.waitForTimeout(11000);
    await register.getByRole('button', { name: 'Create account' }).click();
    await expect(enrollHeading).toBeVisible({ timeout: 8000 });
  }
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Start enrollment' }).click();

  const secretText = await page.getByText(/Manual setup key:/).textContent();
  const secret = secretText?.replace(/^Manual setup key:\s*/, '').trim();
  expect(secret).toBeTruthy();

  await page.getByLabel('I have stored these backup codes').check();
  const verify = page.getByRole('button', { name: 'Verify authenticator' });
  await expect(verify).toBeEnabled();
  await page.getByLabel('Authenticator code').fill(totpCode(secret!));
  await page.getByLabel('Authenticator code').press('Enter');
  const foundation = page.getByRole('heading', { name: 'Foundation' });
  try {
    await expect(foundation).toBeVisible({ timeout: 8000 });
  } catch {
    await page.getByLabel('Authenticator code').fill(totpCode(secret!));
    await page.getByLabel('Authenticator code').press('Enter');
    await expect(foundation).toBeVisible({ timeout: 15000 });
  }
}

async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((violation) =>
    ['serious', 'critical'].includes(violation.impact ?? ''),
  );
  expect(serious).toEqual([]);
}

test('enrolled user imports a synthetic LKR CSV, skips duplicates, and reverses the batch', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `import-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  await enrollFromRegister(page, email);

  await expect(page.getByRole('link', { name: 'Imports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Budgets' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expect(page.getByText(/LKR\s*\d/i)).toHaveCount(0);

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Cash tin');
  await page.getByLabel('Account kind').selectOption('cash');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Cash tin/).first()).toBeVisible();
  await expect(page.getByText(/cash · LKR · 0.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Imports' }).click();
  await expect(page.getByRole('heading', { name: 'Imports' })).toBeVisible();

  const imports = page.locator('#imports');
  await imports.getByLabel('Import account').focus();
  await imports.getByLabel('Statement format').focus();
  await imports.getByLabel('Statement contents').focus();
  await page.keyboard.type(csv);
  await imports.getByLabel('Date column').focus();
  await expect(imports.getByLabel('Date column')).toHaveValue('Date');
  await imports.getByLabel('Amount column').focus();
  await expect(imports.getByLabel('Amount column')).toHaveValue('Amount');
  await imports.getByLabel('Description column').focus();
  await expect(imports.getByLabel('Description column')).toHaveValue(
    'Description',
  );
  await imports.getByRole('button', { name: 'Preview statement' }).focus();
  await page.keyboard.press('Enter');

  await expect(
    imports.getByRole('cell', { name: 'Market', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/cash · LKR · 0.00/).first()).toBeVisible();
  await imports.getByRole('button', { name: 'Commit import' }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByText(/cash · LKR · -25.00/).first()).toBeVisible();
  await expect(imports.getByText(/Cash tin · LKR · -25.00/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Budgets' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await imports.getByLabel('Statement contents').fill(csv);
  await imports.getByRole('button', { name: 'Preview statement' }).click();
  await expect(imports.getByText(/duplicate/i)).toBeVisible();
  await imports.getByRole('button', { name: 'Commit import' }).click();
  await expect(page.getByText(/cash · LKR · -25.00/).first()).toBeVisible();
  await expect(imports.getByText(/Cash tin · LKR · -25.00/)).toBeVisible();

  await imports.getByRole('button', { name: 'Reverse import' }).click();
  await expect(page.getByText(/cash · LKR · 0.00/).first()).toBeVisible();
  await expect(imports.getByText(/Cash tin · LKR · 0.00/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Budgets' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
});

async function writeSyntheticXlsx(): Promise<string> {
  const require = createRequire(
    new URL('../../api/package.json', import.meta.url),
  );
  const ExcelJS = require('exceljs') as {
    Workbook: new () => {
      addWorksheet: (name: string) => {
        addRow: (values: Array<string>) => void;
      };
      xlsx: { writeBuffer: () => Promise<ArrayBuffer> };
    };
  };
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Statement');
  sheet.addRow(['Date', 'Amount', 'Description']);
  sheet.addRow(['2026-12-23', '-25.00', 'Market']);
  const directory = await mkdtemp(join(tmpdir(), 'monvra-xlsx-'));
  const filePath = join(directory, 'statement.xlsx');
  await writeFile(filePath, Buffer.from(await workbook.xlsx.writeBuffer()));
  return filePath;
}

test('enrolled user imports a synthetic LKR XLSX, skips duplicates, and reverses the batch', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `import-xlsx-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  await enrollFromRegister(page, email);

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Cash tin');
  await page.getByLabel('Account kind').selectOption('cash');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Cash tin/).first()).toBeVisible();
  await expect(page.getByText(/cash · LKR · 0.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Imports' }).click();
  await expect(page.getByRole('heading', { name: 'Imports' })).toBeVisible();

  const imports = page.locator('#imports');
  await expect(imports.getByRole('option', { name: 'XLSX' })).toBeAttached();
  await expect(imports.getByRole('option', { name: /pdf/i })).toHaveCount(0);
  const workbookPath = await writeSyntheticXlsx();
  await imports.getByLabel('Statement format').selectOption('xlsx');
  await imports.getByLabel('Statement file').setInputFiles(workbookPath);
  await expect(imports.getByLabel('Worksheet')).toHaveValue('Statement');
  await imports.getByLabel('Worksheet').focus();
  await imports.getByLabel('Date column').focus();
  await expect(imports.getByLabel('Date column')).toHaveValue('Date');
  await imports.getByLabel('Amount column').focus();
  await expect(imports.getByLabel('Amount column')).toHaveValue('Amount');
  await imports.getByLabel('Description column').focus();
  await expect(imports.getByLabel('Description column')).toHaveValue(
    'Description',
  );
  await imports.getByRole('button', { name: 'Preview statement' }).focus();
  await page.keyboard.press('Enter');

  await expect(
    imports.getByRole('cell', { name: 'Market', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/cash · LKR · 0.00/).first()).toBeVisible();
  await imports.getByRole('button', { name: 'Commit import' }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByText(/cash · LKR · -25.00/).first()).toBeVisible();
  await expect(imports.getByText(/Cash tin · LKR · -25.00/)).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await imports.getByLabel('Statement file').setInputFiles([]);
  await imports.getByLabel('Statement file').setInputFiles(workbookPath);
  await expect(imports.getByLabel('Worksheet')).toHaveValue('Statement');
  await imports.getByRole('button', { name: 'Preview statement' }).click();
  await expect(imports.getByText(/duplicate/i)).toBeVisible();
  await imports.getByRole('button', { name: 'Commit import' }).click();
  await expect(page.getByText(/cash · LKR · -25.00/).first()).toBeVisible();

  await imports.getByRole('button', { name: 'Reverse import' }).click();
  await expect(page.getByText(/cash · LKR · 0.00/).first()).toBeVisible();
  await expect(imports.getByText(/Cash tin · LKR · 0.00/)).toBeVisible();
});

async function writeSyntheticActualZip(): Promise<string> {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { DatabaseSync } = await import('node:sqlite');
  const require = createRequire(
    new URL('../../api/package.json', import.meta.url),
  );
  const { strToU8, zipSync } = require('fflate') as {
    strToU8: (value: string) => Uint8Array;
    zipSync: (files: Record<string, Uint8Array>) => Uint8Array;
  };
  const directory = await mkdtemp(join(tmpdir(), 'monvra-actual-e2e-'));
  const dbPath = join(directory, 'db.sqlite');
  const database = new DatabaseSync(dbPath);
  database.exec(`
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, name TEXT, type TEXT, closed INTEGER, tombstone INTEGER
    );
    CREATE TABLE categories (
      id TEXT PRIMARY KEY, name TEXT, is_income INTEGER, tombstone INTEGER
    );
    CREATE TABLE payees (
      id TEXT PRIMARY KEY, name TEXT, tombstone INTEGER
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY, date INTEGER, acct TEXT, amount INTEGER, category TEXT,
      payee TEXT, notes TEXT, transferred_id TEXT, parent_id TEXT, isParent INTEGER,
      isChild INTEGER, starting_balance_flag INTEGER, cleared INTEGER, reconciled INTEGER,
      tombstone INTEGER
    );
    CREATE TABLE zero_budgets (
      month INTEGER, category TEXT, amount INTEGER
    );
    CREATE TABLE tags (
      id TEXT PRIMARY KEY, name TEXT, tombstone INTEGER
    );
    CREATE TABLE rules (
      id TEXT PRIMARY KEY, name TEXT
    );
    INSERT INTO accounts VALUES ('acct-cash', 'Cash tin', 'cash', 0, 0);
    INSERT INTO categories VALUES ('cat-food', 'Food', 0, 0);
    INSERT INTO payees VALUES ('payee-market', 'Market', 0);
    INSERT INTO transactions VALUES (
      'txn-1', 20261223, 'acct-cash', -2500, 'cat-food', 'payee-market', '',
      NULL, NULL, 0, 0, 0, 1, 0, 0
    );
    INSERT INTO zero_budgets VALUES (202612, 'cat-food', 10000);
    INSERT INTO tags VALUES ('tag-1', 'groceries', 0);
    INSERT INTO rules VALUES ('rule-1', 'Auto food');
  `);
  database.close();
  const zip = zipSync({
    'db.sqlite': new Uint8Array(await readFile(dbPath)),
    'metadata.json': strToU8(
      JSON.stringify({ defaultCurrencyCode: 'LKR', budgetName: 'Household' }),
    ),
  });
  const filePath = join(directory, 'actual-export.zip');
  await writeFile(filePath, zip);
  await rm(dbPath);
  return filePath;
}

test('enrolled user migrates a synthetic LKR Actual zip into an empty workspace', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `migration-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  await enrollFromRegister(page, email);

  await page.getByRole('link', { name: 'Imports' }).click();
  await expect(page.getByRole('heading', { name: 'Imports' })).toBeVisible();
  const imports = page.locator('#imports');
  await expect(imports.getByText(/no accounts yet/i)).toBeVisible();
  await expect(page.getByText(/LKR\s*\d/i)).toHaveCount(0);

  const zipPath = await writeSyntheticActualZip();
  await imports.getByLabel('Migration source').selectOption('actual');
  await imports.getByLabel('Actual export zip').setInputFiles(zipPath);
  await imports.getByRole('button', { name: 'Preview migration' }).focus();
  await page.keyboard.press('Enter');

  await expect(
    imports.getByRole('cell', { name: 'Market', exact: true }),
  ).toBeVisible();
  await expect(
    imports.getByRole('heading', { name: 'Unsupported-field report' }),
  ).toBeVisible();
  await expect(imports.getByText(/rule rule-1: unsupported/i)).toBeVisible();
  await expect(page.getByText(/LKR\s*\d/i)).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);

  await imports.getByRole('button', { name: 'Commit migration' }).focus();
  await page.keyboard.press('Enter');
  await expect(imports.getByText(/Cash tin · LKR · -25.00/)).toBeVisible();
  await expect(page.getByText(/cash · LKR · -25.00/).first()).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});
