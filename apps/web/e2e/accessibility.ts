import { createHmac, randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

export const password = 'correct-horse-battery';
const origin = 'http://127.0.0.1:4173';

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

export function totpCode(secretBase32: string, now = Date.now()): string {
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

export function section(page: Page, heading: string) {
  return page
    .locator('section')
    .filter({
      has: page.getByRole('heading', { name: heading, exact: true }),
    })
    .last();
}

export async function api<T = { id: string }>(
  page: Page,
  path: string,
  data?: unknown,
): Promise<T> {
  const response =
    data === undefined
      ? await page.request.get('/api' + path)
      : await page.request.post('/api' + path, {
          data,
          headers: { origin },
        });
  expect(
    response.ok(),
    `${path}: ${response.status()} ${response.ok() ? '' : await response.text()}`,
  ).toBe(true);
  return (await response.json()) as T;
}

export async function createUser(page: Page) {
  const email = `a11y-${randomUUID()}@example.com`;
  await api(page, '/auth/sign-up/email', {
    name: 'Synthetic user',
    email,
    password,
  });
  const enabled = await api<{ totpURI: string }>(
    page,
    '/auth/two-factor/enable',
    {
      password,
      method: 'totp',
    },
  );
  const secret = new URL(enabled.totpURI).searchParams.get('secret')!;
  await api(page, '/auth/two-factor/verify-totp', { code: totpCode(secret) });
  return { email, secret };
}

export async function setTheme(page: Page, theme: 'light' | 'dark') {
  const current = await page.evaluate(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );
  if (current !== theme) {
    await page
      .getByRole('button', { name: `Switch to ${theme} theme` })
      .click();
  }
  if (theme === 'dark') {
    await expect(page.locator('html')).toHaveClass(/dark/);
  } else {
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  }
}

export function createAudit(page: Page, info: TestInfo) {
  const failures: string[] = [];
  let scans = 0;

  async function scan(state: string, selectors?: string[]) {
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(page, theme);
      await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await Promise.all(
          document
            .getAnimations()
            .filter(
              (animation) =>
                animation.effect?.getComputedTiming().iterations !== Infinity,
            )
            .map((animation) => animation.finished.catch(() => undefined)),
        );
      });
      let builder = new AxeBuilder({ page });
      if (selectors) builder = builder.include(selectors);
      const result = await builder.analyze();
      scans++;
      const violations = result.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.map((node) => ({
          target: node.target.join(' '),
          summary: node.failureSummary,
        })),
      }));
      if (process.env.MONVRA_A11Y_REPORT) {
        appendFileSync(
          process.env.MONVRA_A11Y_REPORT,
          JSON.stringify({
            project: info.project.name,
            state,
            theme,
            violations,
          }) + '\n',
        );
      }
      for (const violation of violations) {
        failures.push(
          `${state} [${info.project.name}, ${theme}] ${violation.id}: ${violation.help}\n` +
            violation.nodes
              .map((node) => `  ${node.target}: ${node.summary ?? ''}`)
              .join('\n'),
        );
      }
    }
    await setTheme(page, 'light');
  }

  async function reflow(state: string) {
    const original = page.viewportSize()!;
    const sizes = [
      { name: '320 CSS pixels', width: 320, height: 640 },
      {
        // A 1280 × 900 browser window at 200% zoom.
        name: '200% zoom equivalent',
        width: 640,
        height: 450,
      },
    ];
    for (const size of sizes) {
      await page.setViewportSize({ width: size.width, height: size.height });
      const overflow = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const elements = [...document.querySelectorAll('body *')].filter(
          (element) => {
            const rect = element.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return false;
            if (rect.right <= width + 1 && rect.left >= -1) return false;
            for (
              let parent = element.parentElement;
              parent && parent !== document.body;
              parent = parent.parentElement
            ) {
              const style = getComputedStyle(parent);
              if (
                ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX)
              ) {
                return false;
              }
            }
            return true;
          },
        );
        return {
          width,
          scroll: document.documentElement.scrollWidth,
          elements: elements.slice(0, 12).map((element) => {
            const owner = element.closest('[id]');
            return `${element.tagName.toLowerCase()}${element.id ? '#' + element.id : ''} in ${owner?.id ?? 'page'}: ${(element.textContent ?? '').trim().slice(0, 70)} (${Math.round(element.getBoundingClientRect().right)}px)`;
          }),
        };
      });
      if (overflow.scroll > overflow.width + 1) {
        failures.push(
          `${state}: horizontal overflow at ${size.name}: ${overflow.scroll}px > ${overflow.width}px\n  ${overflow.elements.join('\n  ')}`,
        );
      }
    }
    await page.setViewportSize(original);
  }

  async function keyboard(limit = 25) {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.scrollTo(0, 0);
    });
    // Start a fresh document navigation position without reloading.
    const visited: string[] = [];
    for (let index = 0; index < limit; index++) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return null;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          name:
            element.getAttribute('aria-label') ||
            element.id ||
            element.textContent?.trim().slice(0, 50) ||
            element.tagName,
          visible:
            (style.outlineStyle !== 'none' &&
              Number.parseFloat(style.outlineWidth) > 0) ||
            style.boxShadow !== 'none',
          inViewport: rect.bottom > 0 && rect.top < window.innerHeight,
        };
      });
      if (!focus) continue;
      visited.push(focus.name);
      if (!focus.visible) {
        failures.push(`Keyboard focus is not visible on ${focus.name}`);
      }
      if (!focus.inViewport) {
        failures.push(`Focused element is outside the viewport: ${focus.name}`);
      }
    }
    expect(visited.length).toBeGreaterThan(0);
    return visited;
  }

  async function reducedMotion() {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const moving = await page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((element) => {
          const style = getComputedStyle(element);
          const animation =
            style.animationName !== 'none' &&
            style.animationDuration
              .split(',')
              .some((value) => Number.parseFloat(value) > 0.01);
          const transition = style.transitionDuration
            .split(',')
            .some((value) => Number.parseFloat(value) > 0.01);
          return animation || transition;
        })
        .slice(0, 10)
        .map(
          (element) =>
            `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 100)}`,
        ),
    );
    if (moving.length) {
      failures.push(`Motion remains with reduced motion: ${moving.join(', ')}`);
    }
  }

  async function finish() {
    await info.attach('accessibility-audit', {
      body: JSON.stringify({ scans, failures }, null, 2),
      contentType: 'application/json',
    });
    expect(failures, failures.join('\n\n')).toEqual([]);
  }

  return { scan, reflow, keyboard, reducedMotion, finish };
}
