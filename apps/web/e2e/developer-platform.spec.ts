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

async function createKey(
  page: Page,
  name: string,
  scope: string,
): Promise<string> {
  const platform = page.locator('#developer-platform');
  await platform.getByLabel('Key name').fill(name);
  await platform.getByLabel('Key scope').selectOption(scope);
  await platform.getByRole('button', { name: 'Create API key' }).click();
  await expect(
    platform.getByText(new RegExp(`${name} · mvk_.* · ${scope}`)),
  ).toBeVisible();
  const copy = platform.getByText(/Copy this API key now/);
  await expect(copy).toBeVisible();
  const text = await copy.textContent();
  const token = text?.split(':').at(-1)?.trim();
  expect(token).toMatch(/^mvk_/);
  return token!;
}

test('enrolled user opens Developer-platform, uses a scoped key, and keeps the session ledger', async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const email = `devplat-e2e-${testInfo.project.name}-${Date.now()}@example.com`;
  await enrollFromRegister(page, email);

  await expect(
    page.getByRole('heading', { name: 'Developer-platform' }),
  ).toBeVisible();
  await expect(page.getByText(/No API keys yet/)).toBeVisible();
  await expect(page.getByText(/No webhooks yet/)).toBeVisible();
  await expect(page.getByText(/^mvk_/)).toHaveCount(0);

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Account name').fill('Cash tin');
  await page.getByLabel('Account kind').selectOption('cash');
  await page.getByLabel('Account currency').selectOption('LKR');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Cash tin · LKR · 0.00/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Developer-platform' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Developer-platform' }),
  ).toBeVisible();

  const readToken = await createKey(page, 'Read books', 'ledger:read');
  await expect(page.getByText(/Read books · mvk_/)).toBeVisible();
  await expect(page.getByText(readToken)).toBeVisible();

  const listed = await page.request.get('/api/v1/ledger/accounts', {
    headers: { authorization: `Bearer ${readToken}` },
  });
  expect(listed.status()).toBe(200);
  const accounts = (await listed.json()) as {
    accounts: Array<{ id: string; name: string; balanceMinor: number }>;
  };
  const cash = accounts.accounts.find((account) => account.name === 'Cash tin');
  expect(cash?.balanceMinor).toBe(0);

  const refused = await page.request.post('/api/v1/ledger/transactions', {
    headers: {
      authorization: `Bearer ${readToken}`,
      'content-type': 'application/json',
    },
    data: {
      date: '2026-12-25',
      kind: 'expense',
      accountId: cash!.id,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    },
  });
  expect(refused.status()).toBe(403);

  const writeToken = await createKey(page, 'Write books', 'ledger:write');
  const posted = await page.request.post('/api/v1/ledger/transactions', {
    headers: {
      authorization: `Bearer ${writeToken}`,
      'content-type': 'application/json',
    },
    data: {
      date: '2026-12-25',
      kind: 'expense',
      accountId: cash!.id,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    },
  });
  expect(posted.status()).toBe(200);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Foundation' })).toBeVisible();
  await page.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByText(/Cash tin · LKR · -15.00/).first()).toBeVisible();
  await page.getByRole('link', { name: 'Transactions' }).click();
  await expect(
    page.locator('#transactions').getByText('Market', { exact: true }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Developer-platform' }).click();
  await expect(
    page.getByRole('link', { name: 'Versioned API docs' }),
  ).toHaveAttribute('href', '/api/v1/openapi.json');
  await expectNoSeriousAxeViolations(page);
});
