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
