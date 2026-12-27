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

function plusYears(years: number): string {
  const [year, month, day] = todayOn().split('-').map(Number);
  return `${String((year ?? 2026) + years).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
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

test('enrolled user saves and reruns a goal scenario without changing books', async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const email = `ltp-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  const today = todayOn();
  await enrollFromRegister(page, email);

  await page.getByRole('link', { name: 'Planning' }).click();
  const planning = page.locator('#planning');
  await expect(planning.getByText(/no long-term scenarios yet/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Cash tin');
  await page.getByLabel('Account kind').selectOption('cash');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Cash tin · LKR · 0.00/).first()).toBeVisible();

  await page.getByLabel('Category name').fill('Salary');
  await page.getByLabel('Category kind').selectOption('income');
  await page.getByRole('button', { name: 'Create category' }).click();
  await expect(
    page
      .locator('#accounts')
      .getByRole('paragraph')
      .filter({ hasText: 'Salary' }),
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

  await transactions.getByLabel('Transaction kind').selectOption('income');
  await transactions.getByLabel('Date', { exact: true }).fill(today);
  await transactions.getByLabel('Category', { exact: true }).selectOption({
    label: 'Salary',
  });
  await transactions.getByLabel('Transaction amount').fill('50.00');
  await transactions.getByLabel('Payee').fill('Salary');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText(/Cash tin · LKR · 250.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Investments' }).click();
  const investments = page.locator('#investments');
  await investments.getByLabel('Portfolio name').fill('Brokerage');
  await investments.getByLabel('Settlement account').selectOption({
    label: 'Cash tin',
  });
  await investments.getByRole('button', { name: 'Create portfolio' }).click();
  await investments.getByLabel('Security name').fill('Example share');
  await investments.getByLabel('Ticker', { exact: true }).fill('EXPL');
  await investments.getByRole('button', { name: 'Create security' }).click();
  await investments.getByLabel('Buy security').selectOption({ label: 'EXPL' });
  await investments.getByLabel('Buy quantity').fill('1');
  await investments.getByLabel('Buy amount').fill('100.00');
  await investments.getByLabel('Buy date').fill(today);
  await investments.getByRole('button', { name: 'Record buy' }).click();
  await expect(page.getByText(/Cash tin · LKR · 150.00/).first()).toBeVisible();
  await investments
    .getByLabel('Price security')
    .selectOption({ label: 'EXPL' });
  await investments.getByLabel('Unit price').fill('120.00');
  await investments.getByLabel('Price date').fill(today);
  await investments.getByRole('button', { name: 'Record price' }).click();
  await expect(investments.getByText(/market value 120.00 LKR/i)).toBeVisible();

  await page.getByRole('link', { name: 'Planning' }).click();
  await planning.getByLabel('Loan name', { exact: true }).fill('Scooter');
  await planning.getByLabel('Loan principal', { exact: true }).fill('400.00');
  await planning
    .getByLabel('Annual interest percent', { exact: true })
    .fill('0');
  await planning.getByLabel('Loan payment', { exact: true }).fill('50.00');
  await planning.getByLabel('Loan next due', { exact: true }).fill(today);
  await planning.getByRole('button', { name: 'Create loan' }).click();
  await expect(
    planning.getByText(/Scooter · remaining 400.00 LKR/),
  ).toBeVisible();

  await planning.getByLabel('Scenario name').fill('House');
  await planning.getByLabel('Goal target amount').fill('500.00');
  await planning.getByLabel('Goal target date').fill(plusYears(1));
  await planning.getByLabel('Expected annual return bps').fill('0');
  await planning.getByLabel('Annual volatility bps').fill('0');
  await planning.getByLabel('Annual inflation bps').fill('0');
  await planning.getByLabel('Monthly income override').fill('200.00');
  await planning.getByLabel('Monthly spending override').fill('100.00');
  await planning.getByLabel('Scenario seed').fill('42');
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/api/planning/scenarios') &&
      response.request().method() === 'POST',
  );
  await planning.getByRole('button', { name: 'Save scenario' }).focus();
  await page.keyboard.press('Enter');
  expect((await saved).status()).toBe(200);
  await expect(planning.getByText(/House · goal · seed 42/)).toBeVisible();

  await planning.getByRole('button', { name: 'Run House' }).focus();
  await page.keyboard.press('Enter');
  await expect(planning.getByText(/10th percentile .+ LKR/)).toBeVisible();
  const firstP10 = await planning
    .getByText(/10th percentile .+ LKR/)
    .textContent();
  const firstP50 = await planning
    .getByText(/50th percentile .+ LKR/)
    .textContent();
  const firstP90 = await planning
    .getByText(/90th percentile .+ LKR/)
    .textContent();

  await planning.getByRole('button', { name: 'Run House' }).click();
  await expect(planning.getByText(firstP10 ?? '')).toBeVisible();
  await expect(planning.getByText(firstP50 ?? '')).toBeVisible();
  await expect(planning.getByText(firstP90 ?? '')).toBeVisible();

  await planning.getByRole('button', { name: 'Edit House' }).click();
  await planning.getByLabel('Monthly spending override').fill('80.00');
  await planning.getByRole('button', { name: 'Update scenario' }).click();
  await expect(planning.getByText(/House · goal · seed 42/)).toBeVisible();
  await planning.getByRole('button', { name: 'Run House' }).click();
  await expect(planning.getByText(/10th percentile .+ LKR/)).toBeVisible();

  await expect(page.getByText(/Cash tin · LKR · 150.00/).first()).toBeVisible();
  await expect(
    planning.getByText(/Scooter · remaining 400.00 LKR/),
  ).toBeVisible();
  await expect(
    planning.getByRole('heading', { name: 'Cash-flow' }),
  ).toBeVisible();
  await expect(planning.getByText(/full safe to spend/i)).toBeVisible();
  await page.getByRole('link', { name: 'Investments' }).click();
  await expect(
    page.locator('#investments').getByText(/market value 120.00 LKR/i),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Planning' }).click();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});
