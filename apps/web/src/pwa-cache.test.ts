import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('the service worker does not cache API or health responses', () => {
  const config = readFileSync('vite.config.ts', 'utf8');
  expect(config).toMatch(/runtimeCaching/);
  expect(config).toMatch(/handler:\s*'NetworkOnly'/);
  expect(config).toMatch(/\/api/);
  expect(config).toMatch(/\/health/);
});
