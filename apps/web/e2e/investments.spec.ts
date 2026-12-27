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

test('enrolled user records a buy and sees market value distinct from cash', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `invest-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  const today = todayOn();
  await enrollFromRegister(page, email);

  await expect(page.getByRole('link', { name: 'Investments' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expect(
    page.getByText(/no portfolios or securities yet/i),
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

  await page.getByRole('link', { name: 'Investments' }).click();
  const investments = page.locator('#investments');
  await expect(
    investments.getByRole('heading', { name: 'Investments' }),
  ).toBeVisible();
  await investments.getByLabel('Portfolio name').fill('Brokerage');
  await investments.getByLabel('Settlement account').selectOption({
    label: 'Cash tin',
  });
  await investments.getByRole('button', { name: 'Create portfolio' }).click();
  await investments.getByLabel('Security name').fill('Example share');
  await investments.getByLabel('Ticker', { exact: true }).fill('EXPL');
  await investments.getByRole('button', { name: 'Create security' }).click();
  await expect(investments.getByLabel('Buy security')).toBeVisible();

  await investments.getByLabel('Buy security').selectOption({ label: 'EXPL' });
  await investments.getByLabel('Buy quantity').focus();
  await page.keyboard.type('1');
  await investments.getByLabel('Buy amount').fill('100.00');
  await investments.getByLabel('Buy date').fill(today);
  await investments.getByRole('button', { name: 'Record buy' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Cash tin · LKR · 100.00/).first()).toBeVisible();
  await expect(investments.getByText(/unvalued/i)).toBeVisible();
  await expect(
    investments.getByText(/Posted settlement cash: 100.00 LKR/),
  ).toBeVisible();

  await investments
    .getByLabel('Price security')
    .selectOption({ label: 'EXPL' });
  await investments.getByLabel('Unit price').fill('120.00');
  await investments.getByLabel('Price date').fill(today);
  await investments.getByRole('button', { name: 'Record price' }).click();
  await expect(investments.getByText(/market value 120.00 LKR/i)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 100.00/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});
