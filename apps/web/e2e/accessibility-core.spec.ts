import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { api, createAudit, password, section, totpCode } from './accessibility';

test('core screens and authentication states are accessible', async ({
  page,
}, info) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(10000);
  const audit = createAudit(page, info);
  const email = `a11y-core-${randomUUID()}@example.com`;

  let release!: () => void;
  let gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/auth/get-session**', async (route) => {
    await gate;
    await route.continue().catch(() => undefined);
  });
  await page.goto('/');
  await expect(
    page.getByRole('status', { name: 'Checking session' }),
  ).toBeVisible();
  await audit.reducedMotion();
  await audit.scan('Session loading');
  release();
  await page.unrouteAll({ behavior: 'wait' });

  await expect(
    page.getByRole('heading', { name: 'Sign in to Monvra' }),
  ).toBeVisible();
  await audit.scan('Sign-in and registration');
  await audit.reflow('Sign-in and registration');

  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Sign in to Monvra' }),
  ).toBeVisible();
  await page.bringToFront();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to content' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#content$/);

  const login = section(page, 'Sign in');
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(login.getByRole('alert')).toBeVisible();
  await expect(login.getByLabel('Email')).toHaveAccessibleDescription(
    'Email and password are required.',
  );
  const register = section(page, 'Create an account');
  await register.getByRole('button', { name: 'Create account' }).click();
  await expect(register.getByRole('alert')).toBeVisible();
  await audit.scan('Sign-in and registration errors');

  await register.getByLabel('Name').fill('Synthetic user');
  await register.getByLabel('Email').fill(email);
  await register.getByLabel('Password').fill(password);
  await register.getByLabel('Password').press('Enter');
  const enrollment = section(page, 'Enroll an authenticator');
  await expect(enrollment).toBeVisible();
  await expect(page.locator('#content')).toBeFocused();
  await audit.scan('Authenticator enrollment');
  await enrollment.getByRole('button', { name: 'Start enrollment' }).click();
  await expect(enrollment.getByRole('alert')).toBeVisible();
  await audit.scan('Authenticator enrollment error');
  await enrollment.getByLabel('Password').fill(password);
  await enrollment.getByRole('button', { name: 'Start enrollment' }).click();
  const secretText = await page.getByText(/Manual setup key:/).textContent();
  const secret = secretText!.replace(/^Manual setup key:\s*/, '').trim();
  await audit.scan('Authenticator setup and backup codes');
  await audit.reflow('Authenticator setup');
  await enrollment.getByLabel('I have stored these backup codes').check();
  await enrollment.getByLabel('Authenticator code').fill(totpCode(secret));
  await enrollment.getByLabel('Authenticator code').press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Foundation', exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(500);

  const core = [
    '#accounts',
    '#transactions',
    '#reconciliation',
    '#imports',
    'header',
    'nav',
  ];
  await audit.scan(
    'Empty accounts, transactions, reconciliation, and imports',
    core,
  );
  await audit.scan('Account settings');

  const accounts = page.locator('#accounts');
  await accounts.getByRole('button', { name: 'Create account' }).click();
  await expect(accounts.getByRole('alert')).toBeVisible();

  const transactions = page.locator('#transactions');
  const reconciliation = page.locator('#reconciliation');
  await reconciliation
    .getByRole('button', { name: 'Start reconciliation' })
    .click();
  await expect(reconciliation.getByRole('alert')).toHaveText(
    'Choose an account to reconcile.',
  );

  const imports = page.locator('#imports');
  await audit.scan('Ledger and import validation errors', core);

  const settings = section(page, 'Account settings');
  await settings.getByRole('button', { name: 'Change password' }).click();
  await expect(settings.getByRole('alert')).toBeVisible();
  const data = section(page, 'Account data');
  await data
    .getByRole('button', { name: 'Delete account', exact: true })
    .click();
  await expect(data.getByRole('alert')).toBeVisible();
  await audit.scan('Account settings and deletion errors');

  const account = await api(page, '/ledger/accounts', {
    name: 'Cash tin',
    kind: 'cash',
    currency: 'LKR',
  });
  await api(page, '/ledger/transactions', {
    date: '2026-12-23',
    kind: 'income',
    accountId: account.id,
    amountMinor: 10000,
    currency: 'LKR',
    payee: 'Synthetic income',
  });

  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/ledger/**', async (route) => {
    await gate;
    await route.continue().catch(() => undefined);
  });
  await page.goto('/');
  await expect(page.locator('#accounts')).toBeVisible();
  await audit.scan('Ledger loading', core);
  release();
  await page.unrouteAll({ behavior: 'wait' });
  await expect(
    transactions.getByText('Synthetic income', { exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(500);

  await transactions.getByLabel('Transaction amount').fill('invalid');
  await transactions.getByRole('button', { name: 'Post transaction' }).click();
  await expect(transactions.getByRole('alert').first()).toBeVisible();
  await audit.scan('Transaction validation error', ['#transactions']);

  await transactions.getByLabel('Transaction amount').fill('12.00');
  await transactions.getByLabel('Payee', { exact: true }).fill('Draft payee');
  await transactions.getByRole('button', { name: 'Save draft' }).click();
  await expect(
    transactions.getByText(/Unposted draft saved on this device/),
  ).toBeVisible();

  await reconciliation.getByLabel('Reconcile account').selectOption(account.id);
  await reconciliation.getByLabel('Statement balance').fill('100.00');
  await reconciliation
    .getByRole('button', { name: 'Start reconciliation' })
    .click();
  await expect(
    reconciliation.getByRole('button', { name: 'Finish reconciliation' }),
  ).toBeVisible();
  await reconciliation
    .getByRole('button', { name: 'Finish reconciliation' })
    .click();
  await expect(reconciliation.getByRole('alert')).toBeVisible();

  await imports.getByLabel('Import account').selectOption(account.id);
  await imports.getByLabel('Statement contents').fill('invalid statement');
  await imports.getByRole('button', { name: 'Preview statement' }).click();
  await expect(imports.getByRole('alert').first()).toBeVisible();
  await audit.scan('Import validation error', ['#imports']);
  await imports
    .getByLabel('Statement contents')
    .fill('Date,Amount,Description\n2026-12-23,-25.00,Market\n');
  await imports.getByRole('button', { name: 'Preview statement' }).click();
  await expect(
    imports.getByRole('cell', { name: 'Market', exact: true }),
  ).toBeVisible();
  await audit.scan(
    'Populated ledger, reconciliation, draft, and import preview',
    core,
  );
  await audit.reflow('Populated core screens');
  const preview = imports.getByRole('region', {
    name: 'Statement import preview',
  });
  await preview.focus();
  await expect(preview).toBeFocused();

  await imports.getByRole('button', { name: 'Commit import' }).click();
  await expect(
    imports.getByRole('button', { name: 'Reverse import' }),
  ).toBeVisible();
  await audit.scan('Committed import', ['#imports']);

  await page.goto('/');
  await expect(transactions).toBeVisible();
  await page.waitForTimeout(500);
  await audit.keyboard(30);
  await audit.reducedMotion();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await login.getByLabel('Email').fill(email);
  await login.getByLabel('Password').fill('incorrect-password');
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(login.getByRole('alert')).toBeVisible();
  await login.getByLabel('Password').fill(password);
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  const challenge = section(page, 'Second factor required');
  await expect(challenge).toBeVisible();
  await audit.scan('Authenticator challenge');
  await challenge.getByRole('button').first().click();
  await expect(challenge.getByRole('alert')).toBeVisible();
  await audit.scan('Authenticator challenge error');
  await audit.reflow('Authenticator challenge');
  await challenge.getByLabel('Authenticator code').fill(totpCode(secret));
  await challenge.getByLabel('Authenticator code').press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Foundation', exact: true }),
  ).toBeVisible();

  await audit.finish();
});
