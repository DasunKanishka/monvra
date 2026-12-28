import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

function readViteConfig(): string {
  const candidates = ['vite.config.ts', 'apps/web/vite.config.ts'];
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) {
    throw new Error('vite.config.ts was not found');
  }
  return readFileSync(path, 'utf8');
}

test('the service worker does not cache API or health responses', () => {
  const config = readViteConfig();
  expect(config).toMatch(/runtimeCaching/);
  expect(config).toMatch(/handler:\s*'NetworkOnly'/);
  expect(config).toMatch(/\/api/);
  expect(config).toMatch(/\/health/);
});

test('the service worker does not answer the notices file with the app shell', () => {
  const denylist = /navigateFallbackDenylist:\s*\[([^\]]*)\]/.exec(
    readViteConfig(),
  )?.[1];

  expect(denylist).toContain('third-party-notices');
});
