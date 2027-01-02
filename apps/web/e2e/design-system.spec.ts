import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createAudit } from './accessibility';

test.beforeEach(async ({ page }) => {
  await page.goto('/design-system');
  await expect(
    page.getByRole('heading', { name: 'Design system gallery' }),
  ).toBeVisible();
});

test('the gallery is accessible in both themes and fits a narrow screen', async ({
  page,
}, info) => {
  const audit = createAudit(page, info);
  await page.getByText('View as a table').first().click();
  await page.getByRole('button', { name: 'Show success' }).click();
  await page.getByRole('button', { name: 'Show warning' }).click();
  await page.getByRole('button', { name: 'Show error' }).click();
  await audit.scan('gallery');
  await audit.reflow('gallery');
  await audit.reducedMotion();
  await audit.finish();
});

test('the keyboard reaches the first control', async ({ page }) => {
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Switch to dark theme' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveClass(/dark/);
});

for (const kind of ['modal', 'drawer']) {
  test(`the ${kind} holds focus and gives it back`, async ({ page }, info) => {
    const opener = page.getByRole('button', { name: `Open ${kind}` });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Sample ${kind}` });
    const close = dialog.getByRole('button', { name: 'Close' });
    await expect(close).toBeFocused();

    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    for (let index = 0; index < 6; index++) {
      await page.keyboard.press('Tab');
      await expect(dialog.locator(':focus')).toHaveCount(1);
    }

    for (const dark of [false, true]) {
      await page.evaluate(
        (on) => document.documentElement.classList.toggle('dark', on),
        dark,
      );
      const result = await new AxeBuilder({ page }).include('dialog').analyze();
      expect(result.violations.map(({ id }) => id)).toEqual([]);
      await info.attach(`${kind}-${dark ? 'dark' : 'light'}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}

test('a chart reads out the value under the pointer', async ({ page }) => {
  const chart = page.getByRole('figure', { name: 'Sample net flow' });
  await expect(chart.getByText('Jun 380 sample')).toBeVisible();
  await chart.getByRole('img').hover({ position: { x: 5, y: 80 } });
  await expect(chart.getByText('Jan 420 sample')).toBeVisible();
});
