import { expect, test, vi } from 'vitest';
import worker from './worker.js';

test('API routes fail closed when the Better Auth secret is missing', () => {
  expect(() =>
    worker.fetch(new Request('https://monvra.example/health'), {
      MONVRA_ENV: 'test',
    }),
  ).toThrow('Invalid environment');
});

test('GET /health stays on the API when static assets are bound', async () => {
  const assetsFetch = vi.fn(async () => new Response('asset'));
  const response = await worker.fetch(
    new Request('https://monvra.example/health'),
    {
      MONVRA_ENV: 'test',
      BETTER_AUTH_SECRET: 'a'.repeat(32),
      DB: {
        prepare: () => ({
          first: async () => ({ ok: 1 }),
        }),
      },
      ASSETS: { fetch: assetsFetch },
    },
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ok: true,
    service: 'monvra-api',
    persistence: 'up',
  });
  expect(assetsFetch).not.toHaveBeenCalled();
});

test('non-API routes are served from the static asset binding', async () => {
  const assetsFetch = vi.fn(
    async () =>
      new Response('<!doctype html><title>Monvra</title>', {
        headers: { 'content-type': 'text/html' },
      }),
  );

  const response = await worker.fetch(new Request('https://monvra.example/'), {
    MONVRA_ENV: 'test',
    BETTER_AUTH_SECRET: 'a'.repeat(32),
    ASSETS: { fetch: assetsFetch },
  });

  expect(assetsFetch).toHaveBeenCalledOnce();
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('Monvra');
});
