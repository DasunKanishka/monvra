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

test('enrolled user links a posted LKR payment to a monthly bill', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `planning-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  const today = todayOn();
  await enrollFromRegister(page, email);

  await expect(page.getByRole('link', { name: 'Planning' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expect(page.getByText(/no bills, goals, or loans yet/i)).toBeVisible();
  await expect(page.getByText(/LKR\s*\d/i)).toHaveCount(0);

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
  await transactions.getByLabel('Category', { exact: true }).selectOption({
    label: 'Food',
  });
  await transactions.getByLabel('Transaction amount').fill('25.00');
  await transactions.getByLabel('Payee').fill('Market');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText('Market', { exact: true })).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 175.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Planning' }).click();
  const planning = page.locator('#planning');
  await expect(
    planning.getByRole('heading', { name: 'Planning' }),
  ).toBeVisible();
  await planning.getByLabel('Bill name').focus();
  await page.keyboard.type('Internet');
  await planning.getByLabel('Bill amount').focus();
  await page.keyboard.type('25.00');
  await planning.getByLabel('Bill next due').fill(today);
  await planning.getByRole('button', { name: 'Create bill' }).focus();
  await page.keyboard.press('Enter');
  await expect(planning.getByText(/Internet/)).toBeVisible();
  await expect(
    planning.getByText(new RegExp(`${today} · unpaid`)),
  ).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 175.00/).first()).toBeVisible();

  await planning.getByLabel('Link posted transaction').first().selectOption({
    label: 'Market',
  });
  await expect(planning.getByText(new RegExp(`${today} · paid`))).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 175.00/).first()).toBeVisible();
  await expect(planning.getByText(/full safe to spend/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});

test('enrolled user detects and accepts a monthly LKR bill from posted history', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const email = `recurrence-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  await enrollFromRegister(page, email);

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
  await transactions.getByLabel('Date', { exact: true }).fill('2026-01-01');
  await transactions.getByLabel('Transaction amount').fill('1000.00');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(
    page.getByText(/Cash tin · LKR · 1000.00/).first(),
  ).toBeVisible();

  const balancesAfterPost = ['975.00', '950.00', '925.00'];
  for (const [index, date] of [
    '2026-01-10',
    '2026-02-10',
    '2026-03-10',
  ].entries()) {
    await transactions.getByLabel('Transaction kind').selectOption('expense');
    await transactions.getByLabel('Date', { exact: true }).fill(date);
    await transactions.getByLabel('Transaction amount').fill('25.00');
    await transactions.getByLabel('Payee').fill('Dialog');
    await transactions
      .getByRole('button', { name: 'Post transaction' })
      .click();
    await expect(
      page
        .getByText(new RegExp(`Cash tin · LKR · ${balancesAfterPost[index]}`))
        .first(),
    ).toBeVisible();
  }

  await page.getByRole('link', { name: 'Planning' }).click();
  const planning = page.locator('#planning');
  await planning.getByRole('button', { name: 'Run detection' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    planning.getByText(/Dialog · 25.00 LKR · monthly/),
  ).toBeVisible();
  await planning.getByRole('button', { name: 'Accept candidate' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    planning.getByText(/Dialog · 25.00 LKR · monthly/),
  ).toBeVisible();
  await expect(planning.getByText(/2026-04-10 · unpaid/)).toBeVisible();
  await expect(page.getByText(/Cash tin · LKR · 925.00/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});

test('enrolled user runs snowball and avalanche payoff without changing books', async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const email = `payoff-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  const today = todayOn();
  await enrollFromRegister(page, email);

  await page.getByRole('link', { name: 'Planning' }).click();
  const planning = page.locator('#planning');
  await expect(
    planning.getByText(/no outstanding loans or cards yet/i),
  ).toBeVisible();

  await planning.getByLabel('Loan name', { exact: true }).fill('Small loan');
  await planning.getByLabel('Loan principal', { exact: true }).fill('400.00');
  await planning
    .getByLabel('Annual interest percent', { exact: true })
    .fill('0');
  await planning.getByLabel('Loan payment', { exact: true }).fill('100.00');
  await planning.getByLabel('Loan next due', { exact: true }).fill(today);
  await planning.getByRole('button', { name: 'Create loan' }).click();
  await expect(
    planning.getByText(/Small loan · remaining 400.00 LKR/),
  ).toBeVisible();

  await planning.getByLabel('Loan name', { exact: true }).fill('Large loan');
  await planning.getByLabel('Loan principal', { exact: true }).fill('800.00');
  await planning
    .getByLabel('Annual interest percent', { exact: true })
    .fill('0');
  await planning.getByLabel('Loan payment', { exact: true }).fill('100.00');
  await planning.getByLabel('Loan next due', { exact: true }).fill(today);
  await planning.getByRole('button', { name: 'Create loan' }).click();
  await expect(
    planning.getByText(/Large loan · remaining 800.00 LKR/),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Visa');
  await page.getByLabel('Account kind').selectOption('credit_card');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Visa · LKR · 0.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Transactions' }).click();
  const transactions = page.locator('#transactions');
  await transactions
    .getByLabel('Transaction kind')
    .selectOption('opening_balance');
  await transactions.getByLabel('Date', { exact: true }).fill(today);
  await transactions.getByLabel('Account', { exact: true }).selectOption({
    label: 'Visa',
  });
  await transactions.getByLabel('Transaction amount').fill('1200.00');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByText(/Visa · LKR · 1200.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Planning' }).click();
  await expect(
    planning.getByText(/Visa · remaining 1200.00 LKR/),
  ).toBeVisible();
  await planning.getByLabel('Visa annual interest percent').focus();
  await page.keyboard.type('12');
  await planning.getByLabel('Visa minimum payment').focus();
  await page.keyboard.type('50.00');
  await planning.getByLabel('Visa next due').fill(today);
  const termsSaved = page.waitForResponse(
    (response) =>
      response.url().includes('/api/planning/payoff/cards/') &&
      response.request().method() === 'PUT',
  );
  await planning.getByRole('button', { name: 'Save Visa terms' }).focus();
  await page.keyboard.press('Enter');
  expect((await termsSaved).status()).toBe(200);
  await planning.getByLabel('Monthly extra').fill('50.00');
  const payoffResponse = page.waitForResponse(
    (response) =>
      response.url().includes('/api/planning/payoff?') &&
      response.request().method() === 'GET',
  );
  const runPlanner = planning.getByRole('button', {
    name: 'Run payoff planner',
  });
  await runPlanner.focus();
  await expect(runPlanner).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await payoffResponse).status()).toBe(200);
  await expect(planning.getByText(/Snowball · payoff/)).toBeVisible();
  await expect(planning.getByText(/Avalanche · payoff/)).toBeVisible();
  await expect(
    planning.getByText(/Small loan · remaining 400.00 LKR/),
  ).toBeVisible();
  await expect(
    planning.getByText(/Large loan · remaining 800.00 LKR/),
  ).toBeVisible();
  await expect(page.getByText(/Visa · LKR · 1200.00/).first()).toBeVisible();

  await expectNoSeriousAxeViolations(page);
});
