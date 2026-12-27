import { expect, test } from '@playwright/test';
import { api, createAudit, createUser, section } from './accessibility';

const modules = [
  '#budgets',
  '#planning',
  '#investments',
  '#business',
  '#intelligence',
  '#reports',
  '#household',
  '#developer-platform',
  '#rate-book',
];

test('financial and collaboration modules are accessible', async ({
  page,
}, info) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(10000);
  const audit = createAudit(page, info);
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
  }).format(new Date());
  const conversion = section(page, 'Convert');
  await createUser(page);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    /\/api\/(budget|planning|investments|business|intelligence|reports|households|workspaces|developer-platform|fx|currencies)(\/|\?|$)/,
    async (route) => {
      await gate;
      await route.continue().catch(() => undefined);
    },
  );
  await page.goto('/');
  await expect(page.locator('#budgets')).toBeVisible();
  await audit.scan('Financial modules loading', modules);
  release();
  await page.unrouteAll({ behavior: 'wait' });
  await expect(page.getByText(/no budget periods yet/i)).toBeVisible();
  await expect(page.getByText(/No rates recorded yet/i)).toBeVisible();
  await page.waitForTimeout(500);

  await audit.scan('Empty financial and collaboration modules');
  await audit.reflow('Empty financial and collaboration modules');

  const budgets = page.locator('#budgets');
  await budgets.getByLabel('Period start').fill('2026-12-31');
  await budgets.getByLabel('Period end').fill('2026-12-01');

  const reports = page.locator('#reports');
  await reports.getByLabel('From date').fill('2026-12-31');
  await reports.getByLabel('To date').fill('2026-12-01');

  const household = page.locator('#household');
  await household.getByLabel('Invitation token').fill('invalid-invitation');

  for (const selector of modules) {
    const container = page.locator(selector);
    const form =
      selector === '#household'
        ? container.locator('form').filter({
            has: page.getByLabel('Invitation token'),
          })
        : container.locator('form').first();
    await expect(form, selector).toBeVisible();
    await form.evaluate((element: HTMLFormElement) => {
      element.noValidate = true;
      element.requestSubmit();
      element.noValidate = false;
    });
    await expect(container.getByRole('alert').first(), selector).toBeVisible();
  }
  await conversion.getByLabel('Amount', { exact: true }).fill('invalid');
  await conversion.locator('form').evaluate((element: HTMLFormElement) => {
    element.noValidate = true;
    element.requestSubmit();
    element.noValidate = false;
  });
  await expect(conversion.getByRole('alert')).toBeVisible();
  await audit.scan('Financial and collaboration validation errors');

  const account = await api(page, '/ledger/accounts', {
    name: 'Cash tin',
    kind: 'cash',
    currency: 'LKR',
  });
  const food = await api(page, '/ledger/categories', {
    name: 'Food',
    kind: 'expense',
  });
  await api(page, '/ledger/transactions', {
    date: today,
    kind: 'opening_balance',
    accountId: account.id,
    amountMinor: 20000,
    currency: 'LKR',
  });
  await api(page, '/ledger/transactions', {
    date: today,
    kind: 'expense',
    accountId: account.id,
    categoryId: food.id,
    amountMinor: 2500,
    currency: 'LKR',
    payee: 'Market',
  });
  await page.goto('/');
  await expect(
    page
      .locator('#accounts')
      .getByText(/Cash tin/)
      .first(),
  ).toBeVisible();

  await budgets.getByLabel('Period start').fill(`${today.slice(0, 7)}-01`);
  await budgets.getByLabel('Period end').fill(today);
  await budgets.getByRole('button', { name: 'Create period' }).click();
  await expect(budgets.getByLabel('Budget period')).toBeVisible();
  await budgets.getByLabel('Envelope name').fill('Food');
  await budgets.getByLabel('Envelope category').selectOption({ label: 'Food' });
  await budgets.getByRole('button', { name: 'Create envelope' }).click();
  await expect(
    budgets.locator('#allocate-envelope option', { hasText: /^Food$/ }),
  ).toHaveCount(1);

  const planning = page.locator('#planning');
  await planning.getByLabel('Bill name').fill('Internet');
  await planning.getByLabel('Bill amount').fill('25.00');
  await planning.getByLabel('Bill next due').fill(today);
  await planning.getByRole('button', { name: 'Create bill' }).click();
  await expect(planning.getByText(/Internet/)).toBeVisible();

  const investments = page.locator('#investments');
  await investments.getByLabel('Portfolio name').fill('Brokerage');
  await investments
    .getByLabel('Settlement account')
    .selectOption({ label: 'Cash tin' });
  await investments.getByRole('button', { name: 'Create portfolio' }).click();
  await investments.getByLabel('Security name').fill('Example share');
  await investments.getByLabel('Ticker', { exact: true }).fill('EXPL');
  await investments.getByRole('button', { name: 'Create security' }).click();
  await expect(investments.getByLabel('Buy security')).toBeVisible();
  await investments.getByLabel('Buy security').selectOption({ label: 'EXPL' });
  await investments.getByLabel('Buy quantity').fill('1');
  await investments.getByLabel('Buy amount').fill('100.00');
  await investments.getByLabel('Buy date').fill(today);
  await investments.getByRole('button', { name: 'Record buy' }).click();
  await expect(investments.getByText(/unvalued/i)).toBeVisible();
  await investments
    .getByLabel('Price security')
    .selectOption({ label: 'EXPL' });
  await investments.getByLabel('Unit price').fill('120.00');
  await investments.getByLabel('Price date').fill(today);
  await investments.getByRole('button', { name: 'Record price' }).click();
  await expect(investments.getByText(/market value 120.00 LKR/i)).toBeVisible();

  const business = page.locator('#business');
  await business.getByLabel('Business name').fill('Studio');
  await business.getByRole('button', { name: 'Create business' }).click();
  await expect(business.getByText(/Studio · LKR/)).toBeVisible();
  await business.getByLabel('Client name').fill('Acme');
  await business.getByRole('button', { name: 'Create client' }).click();
  await expect(business.getByLabel('Invoice client')).toBeVisible();
  await business.getByLabel('Invoice client').selectOption({ label: 'Acme' });
  await business.getByLabel('Invoice description').fill('December work');
  await business.getByLabel('Invoice amount').fill('100.00');
  await business.getByLabel('Invoice date').fill(today);
  await business.getByRole('button', { name: 'Create invoice' }).click();
  await expect(business.getByText(/Invoice 100.00 LKR · draft/)).toBeVisible();

  const intelligence = page.locator('#intelligence');
  await intelligence.getByLabel('Merchant name').fill('Corner stall');
  await intelligence.getByRole('button', { name: 'Create merchant' }).click();
  await expect(
    intelligence.getByRole('button', { name: 'Add alias' }),
  ).toBeVisible();

  const developer = page.locator('#developer-platform');
  await developer.getByLabel('Key name').fill('Read books');
  await developer.getByLabel('Key scope').selectOption('ledger:read');
  await developer.getByRole('button', { name: 'Create API key' }).click();
  await expect(developer.getByText(/Copy this API key now/)).toBeVisible();

  const rates = page.locator('#rate-book');
  await rates.getByLabel('Rate', { exact: true }).fill('305.25');
  await rates.getByLabel('Effective date').fill(today);
  await rates.getByRole('button', { name: 'Save rate' }).click();
  await expect(rates.getByText('USD/LKR 305.25')).toBeVisible();
  await conversion.getByLabel('Amount', { exact: true }).fill('100.00');
  await conversion.getByLabel('Effective date').fill(today);
  await conversion.getByRole('button', { name: 'Convert' }).click();
  await expect(conversion.getByText('30525.00 LKR')).toBeVisible();

  await reports.getByLabel('From date').fill(`${today.slice(0, 7)}-01`);
  await reports.getByLabel('To date').fill(today);
  await reports.getByRole('button', { name: 'Apply filters' }).click();
  await expect(
    reports.getByRole('img', { name: 'Spend by category chart' }),
  ).toBeVisible();
  const categoryTable = reports.getByRole('table', {
    name: /spend by category/i,
  });
  await expect(categoryTable.getByText('Food', { exact: true })).toBeVisible();
  await expect(categoryTable).toContainText('25.00');
  await expect(
    reports.getByRole('table', { name: 'Daily expense heatmap' }),
  ).toContainText('25.00');

  await audit.scan('Populated financial modules, reports, and FX');
  await audit.reflow('Populated financial modules');
  await audit.reducedMotion();

  await household.getByLabel('Household name').fill('Home books');
  await household.getByRole('button', { name: 'Create household' }).click();
  await expect(
    household.getByRole('heading', { name: 'No household books yet' }),
  ).toBeVisible();
  await household.getByLabel('Invitee email').fill('member@example.com');
  await household.getByLabel('Invite role').selectOption('editor');
  await household.getByRole('button', { name: 'Create invitation' }).click();
  await expect(household.locator('.font-mono')).toBeVisible();
  await audit.scan('Shared household and invitation');
  await audit.reflow('Shared household');

  await page.goto('/');
  await expect(page.locator('#content')).toBeVisible();
  await expect(budgets).toBeVisible();
  await page.bringToFront();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to content' }),
  ).toBeFocused();

  const reportsLink = page.getByRole('link', { name: 'Reports', exact: true });
  await reportsLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#reports$/);
  await reports.locator('#report-account').focus();
  await page.keyboard.press('Tab');
  await expect(reports.locator('#report-category')).toBeFocused();

  for (const selector of modules) {
    const control = page
      .locator(selector)
      .locator(
        'input:not([type="hidden"]):not([type="date"]):not([disabled]), select:not([disabled]), button:not([disabled])',
      )
      .first();
    await control.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(control, selector).toBeFocused();
    const outline = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.outlineStyle !== 'none' &&
        Number.parseFloat(style.outlineWidth) > 0
        ? true
        : style.boxShadow !== 'none';
    });
    expect(outline, `Visible keyboard focus in ${selector}`).toBe(true);
  }

  await audit.finish();
});
