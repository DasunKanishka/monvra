import { readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('shell is keyboard reachable and free of fake figures', async ({
  page,
}) => {
  const response = await page.goto('/');
  expect(response?.headers()['content-security-policy']).toContain(
    "default-src 'self'",
  );

  await expect(
    page.getByRole('heading', { name: 'Sign in to Monvra' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Sign in', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/LKR\s*\d/i)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Source code' })).toBeVisible();
  const noticesLink = page.getByRole('link', { name: 'Third-party notices' });
  await expect(noticesLink).toBeVisible();
  const notices = await page.request.get(
    (await noticesLink.getAttribute('href')) ?? '',
  );
  expect(notices.headers()['content-type']).toContain('text/plain');
  expect(await notices.text()).toContain(
    'Third-party software distributed with Monvra',
  );
  await expect(page.getByRole('heading', { name: 'Foundation' })).toHaveCount(
    0,
  );

  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to content' }),
  ).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: /Switch to (dark|light) theme/ }),
  ).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Overview' })).toBeFocused();
});

test('theme toggle switches the document theme', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('shell has no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((violation) =>
    ['serious', 'critical'].includes(violation.impact ?? ''),
  );
  expect(serious).toEqual([]);
});

test('the production build leaves out the design system gallery', async ({
  page,
}) => {
  await page.goto('/design-system');
  await expect(
    page.getByRole('heading', { name: 'Design system gallery' }),
  ).toHaveCount(0);

  const scripts = readdirSync('dist/assets').filter((file) =>
    file.endsWith('.js'),
  );
  expect(scripts.length).toBeGreaterThan(0);
  for (const file of scripts) {
    expect(readFileSync(`dist/assets/${file}`, 'utf8')).not.toContain(
      'Design system gallery',
    );
  }
});
