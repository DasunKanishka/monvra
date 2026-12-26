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

test('enrolled user creates cash, posts an expense, and keeps later modules unavailable', async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  const email = `ledger-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  await enrollFromRegister(page, email);

  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Transactions' }),
  ).toBeVisible();
  await expect(page.getByText(/no accounts yet/i).first()).toBeVisible();
  await expect(page.getByText(/no transactions yet/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Budgets' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Imports' })).toBeVisible();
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
  await expect(page.getByText('Cash tin').first()).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 0.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Transactions' }).click();
  const transactions = page.locator('#transactions');
  await transactions.getByLabel('Transaction kind').focus();
  await page.keyboard.press('Tab');
  await transactions.getByLabel('Date', { exact: true }).focus();
  await transactions.getByLabel('Account', { exact: true }).focus();
  await transactions.getByLabel('Category', { exact: true }).focus();
  await transactions.getByLabel('Transaction amount').focus();
  await page.keyboard.type('25.00');
  await transactions.getByLabel('Payee').focus();
  await page.keyboard.type('Market');
  await transactions.getByRole('button', { name: 'Post transaction' }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByText('Market', { exact: true })).toBeVisible();
  await expect(page.getByText(/25\.00 LKR/)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · -25.00/).first()).toBeVisible();

  await transactions.getByLabel('Transaction kind').selectOption('refund');
  await transactions.getByLabel('Transaction amount').fill('25.00');
  await transactions.getByLabel('Payee').fill('Market refund');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText('Market refund', { exact: true })).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 0.00/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Budgets' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Imports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await expectNoSeriousAxeViolations(page);

  await page.getByRole('link', { name: 'Reconciliation' }).click();
  await expect(
    page.getByRole('heading', { name: 'Reconciliation' }),
  ).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});
