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

async function enrollFromRegister(
  page: Page,
  email: string,
  name: string,
): Promise<void> {
  await page.goto('/');
  const register = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Create an account' }),
  });
  await register.getByLabel('Name').fill(name);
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

async function selectWorkspace(page: Page, name: RegExp): Promise<void> {
  const switcher = page.getByLabel('Workspace');
  await expect(switcher.locator('option', { hasText: name })).toHaveCount(1);
  const value = await switcher
    .locator('option', { hasText: name })
    .getAttribute('value');
  expect(value).toBeTruthy();
  await switcher.selectOption(value!);
}

async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((violation) =>
    ['serious', 'critical'].includes(violation.impact ?? ''),
  );
  expect(serious).toEqual([]);
}

test('two enrolled users share a household LKR expense according to role', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180000);
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  const ownerEmail = `household-owner-${stamp}@example.com`;
  const editorEmail = `household-editor-${stamp}@example.com`;

  const ownerContext = await browser.newContext();
  const editorContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const editor = await editorContext.newPage();

  await enrollFromRegister(owner, ownerEmail, 'Owner');
  await expect(owner.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(
    owner.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await owner.getByRole('link', { name: 'Accounts' }).click();
  await owner.getByLabel('Account name').fill('Personal cash');
  await owner.getByLabel('Account kind').selectOption('cash');
  await owner.getByLabel('Account currency').selectOption('LKR');
  await owner.getByRole('button', { name: 'Create account' }).click();
  await expect(
    owner.getByText(/Personal cash · LKR · 0.00/).first(),
  ).toBeVisible();

  await owner.getByRole('link', { name: 'Household' }).click();
  await owner.getByLabel('Household name').fill('Home books');
  await owner.getByRole('button', { name: 'Create household' }).click();
  await expect(
    owner.getByRole('heading', { name: 'No household books yet' }),
  ).toBeVisible();
  await expect(owner.getByText(/Personal cash/)).toHaveCount(0);

  await owner.getByLabel('Invitee email').fill(editorEmail);
  await owner.getByLabel('Invite role').selectOption('editor');
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  await expect(
    owner.getByText(/Monvra does not send invite email/),
  ).toBeVisible();
  const token = (
    await owner.locator('#household .font-mono').textContent()
  )?.trim();
  expect(token).toBeTruthy();

  await enrollFromRegister(editor, editorEmail, 'Editor');
  await editor.getByRole('link', { name: 'Household' }).click();
  await editor.getByLabel('Invitation token').fill(token!);
  await editor.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(
    editor.getByLabel('Workspace').locator('option', { hasText: /Home books/ }),
  ).toHaveCount(1);
  await selectWorkspace(editor, /Home books/);
  await expect(editor.getByText(/your role:/i)).toBeVisible();
  await expect(editor.locator('#household span.font-medium')).toHaveText(
    'editor',
  );

  await editor.getByRole('link', { name: 'Accounts' }).click();
  await editor.getByLabel('Account name').fill('Household cash');
  await editor.getByLabel('Account kind').selectOption('cash');
  await editor.getByLabel('Account currency').selectOption('LKR');
  await editor.getByRole('button', { name: 'Create account' }).click();
  await expect(
    editor.getByText(/Household cash · LKR · 0.00/).first(),
  ).toBeVisible();
  await editor.getByLabel('Category name').fill('Food');
  await editor.getByRole('button', { name: 'Create category' }).click();
  await expect(editor.getByText('Food').first()).toBeVisible();

  await editor.getByRole('link', { name: 'Transactions' }).click();
  const transactions = editor.locator('#transactions');
  await transactions.getByLabel('Transaction amount').fill('15.00');
  await transactions.getByLabel('Payee').fill('Market');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(
    editor.locator('#transactions').getByText('Market', { exact: true }),
  ).toBeVisible();
  await expect(editor.getByText(/15\.00 LKR/)).toBeVisible();

  await owner.reload();
  await expect(
    owner.getByRole('heading', { name: 'Foundation' }),
  ).toBeVisible();
  await selectWorkspace(owner, /Home books/);
  await owner.getByRole('link', { name: 'Transactions' }).click();
  await expect(
    owner.locator('#transactions').getByText('Market', { exact: true }),
  ).toBeVisible();

  await owner.getByLabel('Workspace').focus();
  await expect(owner.getByLabel('Workspace')).toBeFocused();
  await selectWorkspace(owner, /Personal/);
  await expect(owner.getByText('Market', { exact: true })).toHaveCount(0);
  await expect(
    owner.getByText(/Personal cash · LKR · 0.00/).first(),
  ).toBeVisible();

  await selectWorkspace(owner, /Home books/);
  await owner.getByLabel(`Role for ${editorEmail}`).selectOption('viewer');
  await editor.reload();
  await expect(
    editor.getByRole('heading', { name: 'Foundation' }),
  ).toBeVisible();
  await selectWorkspace(editor, /Home books/);
  await expect(
    editor.getByText(/a viewer can read household books/i),
  ).toBeVisible();
  await editor.getByRole('link', { name: 'Transactions' }).click();
  await expect(
    editor.getByRole('button', { name: 'Post transaction' }),
  ).toHaveCount(0);
  await expect(
    editor.locator('#transactions').getByText('Market', { exact: true }),
  ).toBeVisible();

  await owner.getByRole('link', { name: 'Household' }).click();
  await expectNoSeriousAxeViolations(owner);
  await expect(
    owner.getByRole('link', { name: 'Developer-platform' }),
  ).toBeVisible();

  await ownerContext.close();
  await editorContext.close();
});
