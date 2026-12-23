import { expect, test } from 'vitest';
import { createApp } from './app.js';

test('GET /health returns the foundation health payload', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'down' },
  });

  const response = await app.request('/health');

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ok: true,
    service: 'monvra-api',
    persistence: 'down',
  });
});
