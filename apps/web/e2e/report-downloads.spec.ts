import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { Workbook } from '../../../api/node_modules/exceljs';
import { readReportPdf } from '../../api/src/report-pdf-fixture';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const password = 'correct-horse-battery';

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

const { Workbook: ExcelWorkbook } = createRequire(
  new URL('../../api/package.json', import.meta.url),
)('exceljs') as { Workbook: new () => Workbook };

async function api<T>(
  page: Page,
  path: string,
  data?: unknown,
  workspaceId?: string,
): Promise<T> {
  const headers = workspaceId ? { 'x-monvra-workspace': workspaceId } : {};
  const response =
    data === undefined
      ? await page.request.get(path, { headers })
      : await page.request.post(path, {
          headers: { ...headers, origin: 'http://127.0.0.1:4173' },
          data,
        });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function seed(page: Page, categoryName: string, workspaceId?: string) {
  const account = await api<{ id: string }>(
    page,
    '/api/ledger/accounts',
    { name: 'Cash', kind: 'cash', currency: 'LKR' },
    workspaceId,
  );
  const category = await api<{ id: string }>(
    page,
    '/api/ledger/categories',
    { name: categoryName, kind: 'expense' },
    workspaceId,
  );
  await api(
    page,
    '/api/ledger/transactions',
    {
      date: todayOn(),
      kind: 'income',
      accountId: account.id,
      amountMinor: 10000,
      currency: 'LKR',
    },
    workspaceId,
  );
  await api(
    page,
    '/api/ledger/transactions',
    {
      date: todayOn(),
      kind: 'expense',
      accountId: account.id,
      categoryId: category.id,
      amountMinor: 2500,
      currency: 'LKR',
    },
    workspaceId,
  );
  await api(
    page,
    '/api/ledger/transactions',
    {
      date: todayOn(),
      kind: 'expense',
      accountId: account.id,
      amountMinor: 700,
      currency: 'LKR',
    },
    workspaceId,
  );
  return category.id;
}

async function download(page: Page, format: string, keyboard = false) {
  const control = page
    .locator('#reports')
    .getByRole('button', { name: `Download ${format}` });
  await expect(control).toBeEnabled();
  const pending = page.waitForEvent('download');
  if (keyboard) {
    await control.focus();
    await page.keyboard.press('Enter');
  } else {
    await control.click();
  }
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(
    new RegExp(`\\.${format.toLowerCase()}$`),
  );
  return readFile((await file.path())!);
}

async function workbook(buffer: Buffer) {
  const book = new ExcelWorkbook();
  await book.xlsx.load(
    buffer as unknown as Parameters<Workbook['xlsx']['load']>[0],
  );
  return book;
}

function sheetRows(book: Workbook, name: string): unknown[][] {
  const rows: unknown[][] = [];
  book.getWorksheet(name)!.eachRow((row) => {
    rows.push((row.values as unknown[]).slice(1));
  });
  return rows;
}

test('enrolled user downloads filtered PDF and XLSX reports', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  await enrollFromRegister(
    page,
    `report-downloads-${testInfo.project.name}-${Date.now()}@example.com`,
  );
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await seed(page, 'Food ආහාර');
  await page.reload();
  await page.getByRole('link', { name: 'Reports' }).click();
  const reports = page.locator('#reports');
  await expect(
    reports.getByText('Expense 32.00', { exact: true }),
  ).toBeVisible();

  await reports
    .locator('#report-category')
    .selectOption({ label: 'Food ආහාර' });
  await expect(
    reports.getByText(/downloads use the previously applied filters/i),
  ).toBeVisible();
  await reports.getByRole('button', { name: 'Apply filters' }).click();
  await expect(
    reports.getByText('Expense 25.00', { exact: true }),
  ).toBeVisible();

  const pdf = readReportPdf(await download(page, 'PDF', true));
  const pdfText = pdf.pages.join('\n');
  expect(pdfText).toContain('Food');
  expect(pdfText).toContain('LKR 25.00');
  expect(pdfText).toContain('Category spending chart');

  const book = await workbook(await download(page, 'XLSX'));
  expect(sheetRows(book, 'Summary')).toContainEqual([
    'Expense',
    25,
    'LKR',
    2500,
  ]);
  expect(sheetRows(book, 'Categories')).toContainEqual([
    'Food ආහාර',
    25,
    'LKR',
    2500,
  ]);

  expect((await download(page, 'CSV')).toString()).toContain(
    'expenseMinor,2500',
  );
  expect(
    (
      JSON.parse((await download(page, 'JSON')).toString()) as {
        expenseMinor: number;
      }
    ).expenseMinor,
  ).toBe(2500);

  const control = reports.getByRole('button', { name: 'Download XLSX' });
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expectNoSeriousAxeViolations(page);
});

test('household viewer downloads the selected household report', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180000);
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  const ownerContext = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173',
    serviceWorkers: 'block',
  });
  const viewerContext = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173',
    serviceWorkers: 'block',
    viewport: testInfo.project.use.viewport ?? { width: 1280, height: 720 },
  });
  try {
    const owner = await ownerContext.newPage();
    const viewer = await viewerContext.newPage();
    const viewerEmail = `download-viewer-${stamp}@example.com`;
    await enrollFromRegister(owner, `download-owner-${stamp}@example.com`);
    await expect(owner.getByRole('link', { name: 'Reports' })).toBeVisible();
    const household = await api<{ id: string }>(owner, '/api/households', {
      name: 'Shared download books',
    });
    await seed(owner, 'Personal category');
    await seed(owner, 'Household category', household.id);
    const invitation = await api<{ token: string }>(
      owner,
      `/api/households/${household.id}/invitations`,
      { email: viewerEmail, role: 'viewer' },
    );

    await enrollFromRegister(viewer, viewerEmail);
    await expect(viewer.getByRole('link', { name: 'Household' })).toBeVisible();
    await api(viewer, '/api/households/invitations/accept', {
      token: invitation.token,
    });
    await viewer.reload();
    await viewer.getByLabel('Workspace').selectOption(household.id);
    await viewer.getByRole('link', { name: 'Reports' }).click();
    await expect(
      viewer.locator('#reports').getByText('Expense 32.00', { exact: true }),
    ).toBeVisible();

    const pdf = readReportPdf(await download(viewer, 'PDF')).pages.join('\n');
    expect(pdf).toContain('Shared download books');
    expect(pdf).toContain('Household category');
    expect(pdf).not.toContain('Personal category');

    const book = await workbook(await download(viewer, 'XLSX'));
    expect(sheetRows(book, 'Summary')).toContainEqual([
      'Workspace',
      'Shared download books',
    ]);
    const csv = (await download(viewer, 'CSV')).toString();
    expect(csv).toContain('expenseMinor,3200');
    const json = JSON.parse((await download(viewer, 'JSON')).toString()) as {
      categories: Array<{ categoryId: string }>;
    };
    const categories = await api<{
      categories: Array<{ id: string; name: string }>;
    }>(viewer, '/api/ledger/categories', undefined, household.id);
    expect(json.categories[0]?.categoryId).toBe(
      categories.categories.find((c) => c.name === 'Household category')?.id,
    );
  } finally {
    await ownerContext.close();
    await viewerContext.close();
  }
});
