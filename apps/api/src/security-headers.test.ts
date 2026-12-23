import { expect, test } from 'vitest';
import { createApp } from './app.js';

test('responses include CSP and framing protections', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'down' },
  });

  const response = await app.request('/health');

  expect(response.headers.get('content-security-policy')).toContain(
    "default-src 'none'",
  );
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
});
