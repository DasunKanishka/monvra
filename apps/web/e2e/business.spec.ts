import { createHmac } from 'node:crypto';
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

test('enrolled user invoices without changing cash until posted income is linked', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `biz-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  const today = todayOn();
  await enrollFromRegister(page, email);

  await expect(page.getByRole('link', { name: 'Business' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expect(
    page.getByText(/no businesses, clients, or invoices yet/i),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Cash tin');
  await page.getByLabel('Account kind').selectOption('cash');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Cash tin · LKR · 0.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Transactions' }).click();
  const transactions = page.locator('#transactions');
  await transactions
    .getByLabel('Transaction kind')
    .selectOption('opening_balance');
  await transactions.getByLabel('Date', { exact: true }).fill(today);
  await transactions.getByLabel('Transaction amount').fill('200.00');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText(/Cash tin · LKR · 200.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Business' }).click();
  const business = page.locator('#business');
  await expect(
    business.getByRole('heading', { name: 'Business' }),
  ).toBeVisible();
  await business.getByLabel('Business name').fill('Studio');
  await business.getByRole('button', { name: 'Create business' }).click();
  await expect(business.getByText(/Studio · LKR/)).toBeVisible();
  await business.getByLabel('Business account').selectOption({
    label: 'Cash tin',
  });
  await business.getByRole('button', { name: 'Link account' }).click();
  await business.getByLabel('Client name').fill('Acme');
  await business.getByRole('button', { name: 'Create client' }).click();
  await expect(business.getByLabel('Invoice client')).toBeVisible();

  await business.getByLabel('Invoice client').selectOption({ label: 'Acme' });
  await business.getByLabel('Invoice description').fill('December work');
  await business.getByLabel('Invoice amount').focus();
  await page.keyboard.type('100.00');
  await business.getByLabel('Invoice date').fill(today);
  await business.getByRole('button', { name: 'Create invoice' }).focus();
  await page.keyboard.press('Enter');
  await expect(business.getByText(/Invoice 100.00 LKR · draft/)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 200.00/).first()).toBeVisible();

  await business.getByRole('button', { name: 'Send invoice' }).click();
  await expect(business.getByText(/Invoice 100.00 LKR · sent/)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 200.00/).first()).toBeVisible();
  await expect(business.getByText(/Unpaid invoices: 100.00 LKR/)).toBeVisible();

  await page.getByRole('link', { name: 'Transactions' }).click();
  await transactions.getByLabel('Transaction kind').selectOption('income');
  await transactions.getByLabel('Date', { exact: true }).fill(today);
  await transactions.getByLabel('Account', { exact: true }).selectOption({
    label: 'Cash tin',
  });
  await transactions.getByLabel('Transaction amount').fill('100.00');
  await transactions.getByLabel('Payee').fill('Acme');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText(/Cash tin · LKR · 300.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Business' }).click();
  await expect(business.locator('#sent-invoice')).toBeVisible();
  await business.locator('#sent-invoice').selectOption({
    label: '100.00 LKR',
  });
  await expect(
    business
      .locator('#posted-income')
      .getByRole('option', { name: '100.00 LKR' }),
  ).toHaveCount(1);
  await business.locator('#posted-income').selectOption({
    label: '100.00 LKR',
  });
  await business.getByRole('button', { name: 'Link payment' }).click();
  await expect(business.getByText(/Invoice 100.00 LKR · paid/)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 300.00/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});
