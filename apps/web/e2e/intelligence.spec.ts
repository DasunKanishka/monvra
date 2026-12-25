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

test('enrolled user accepts a category suggestion without changing cash', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `intel-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  const today = todayOn();
  await enrollFromRegister(page, email);

  await expect(page.getByRole('link', { name: 'Intelligence' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expect(
    page.getByText(/no merchants, rules, or suggestions yet/i),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Cash tin');
  await page.getByLabel('Account kind').selectOption('cash');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Cash tin · LKR · 0.00/).first()).toBeVisible();

  await page.getByLabel('Category name').fill('Food');
  await page.getByLabel('Category kind').selectOption('expense');
  await page.getByRole('button', { name: 'Create category' }).click();
  await expect(
    page
      .locator('#accounts')
      .getByRole('paragraph')
      .filter({ hasText: 'Food' }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Transactions' }).click();
  const transactions = page.locator('#transactions');
  await transactions
    .getByLabel('Transaction kind')
    .selectOption('opening_balance');
  await transactions.getByLabel('Date', { exact: true }).fill(today);
  await transactions.getByLabel('Transaction amount').fill('200.00');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText(/Cash tin · LKR · 200.00/).first()).toBeVisible();

  await transactions.getByLabel('Transaction kind').selectOption('expense');
  await transactions.getByLabel('Date', { exact: true }).fill(today);
  await transactions.getByLabel('Account', { exact: true }).selectOption({
    label: 'Cash tin',
  });
  await transactions.getByLabel('Category', { exact: true }).selectOption({
    label: 'Uncategorised',
  });
  await transactions.getByLabel('Transaction amount').fill('25.00');
  await transactions.getByLabel('Payee').fill('Corner stall');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText(/Cash tin · LKR · 175.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Intelligence' }).click();
  const intelligence = page.locator('#intelligence');
  await intelligence.getByLabel('Merchant name').fill('Corner stall');
  await intelligence.getByRole('button', { name: 'Create merchant' }).click();
  await expect(
    intelligence.getByRole('button', { name: 'Add alias' }),
  ).toBeVisible();
  await intelligence.getByLabel('Alias match').fill('Corner stall');
  await intelligence.getByRole('button', { name: 'Add alias' }).click();
  await intelligence.getByLabel('Payee contains').fill('stall');
  await intelligence.getByLabel('Rule merchant').selectOption({
    label: 'Corner stall',
  });
  await intelligence
    .getByLabel('Rule category')
    .selectOption({ label: 'Food' });
  await intelligence.getByRole('button', { name: 'Create rule' }).click();
  await expect(
    intelligence.getByText(/Corner stall · unapplied suggestion/i),
  ).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 175.00/).first()).toBeVisible();

  await intelligence
    .getByRole('button', { name: 'Accept category Food' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(intelligence.getByText(/Corner stall · Food/)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 175.00/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});
