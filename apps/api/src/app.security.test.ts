import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createApp } from './app.js';
import worker from './worker.js';

const origin = 'https://money.example.com';

function application(turnstile = false) {
  return createApp({
    env: { MONVRA_ENV: 'production', BETTER_AUTH_URL: origin },
    persistence: { health: async () => 'up' },
    ...(turnstile ? { turnstileSiteKey: 'synthetic-site-key' } : {}),
  });
}

test('production API responses include security headers and prevent caching', async () => {
  const app = application();
  for (const path of ['/api/access-policy', '/api/unknown', '/health/ready']) {
    const response = await app.request(`${origin}${path}`);
    expect(response.headers.get('content-security-policy')).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get('strict-transport-security')).toContain(
      'max-age=',
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=()',
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  }
});

test('cookie-authenticated writes reject foreign origins', async () => {
  const app = application();
  const cases: Array<Record<string, string>> = [
    { origin: 'https://foreign.example' },
    { origin: 'null' },
    { origin: 'http://127.0.0.1:5173' },
    { 'sec-fetch-site': 'cross-site' },
    { referer: 'https://foreign.example/page' },
  ];
  for (const extra of cases) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await app.request(`${origin}/api/preferences`, {
        method,
        headers: { cookie: 'session=synthetic', ...extra },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: {
          code: 'invalid_origin',
          message: 'Request origin is not allowed',
        },
      });
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  }

  const sameOrigin = await app.request(`${origin}/api/preferences`, {
    method: 'POST',
    headers: { cookie: 'session=synthetic', origin },
  });
  expect(sameOrigin.status).toBe(401);

  const bearer = await app.request(`${origin}/api/v1/ledger/transactions`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer synthetic',
      cookie: 'session=synthetic',
      origin: 'https://foreign.example',
    },
  });
  expect(bearer.status).toBe(401);
});

test('development writes accept the local web origin', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'development' },
    persistence: { health: async () => 'up' },
  });
  const response = await app.request('http://127.0.0.1:8787/api/preferences', {
    method: 'POST',
    headers: { cookie: 'session=synthetic', origin: 'http://127.0.0.1:5173' },
  });
  expect(response.status).toBe(401);
  expect(response.headers.get('strict-transport-security')).toBeNull();
});

test('Worker web responses use runtime Turnstile settings and cache rules', async () => {
  for (const turnstile of [false, true]) {
    for (const path of ['/', '/accounts', '/sw.js', '/assets/app-123.js']) {
      const response = await worker.fetch(new Request(`${origin}${path}`), {
        MONVRA_ENV: 'production',
        ...(turnstile ? { TURNSTILE_SITE_KEY: 'synthetic-site-key' } : {}),
        ASSETS: {
          fetch: async () =>
            new Response('asset', {
              headers: {
                'content-type': path.endsWith('.js')
                  ? 'text/javascript'
                  : 'text/html',
              },
            }),
        },
      });
      // Whole directives are compared: a substring match would also accept
      // a look-alike host such as challenges.cloudflare.com.attacker.example.
      const directives = (
        response.headers.get('content-security-policy') ?? ''
      ).split('; ');
      expect(directives).toContain("default-src 'self'");
      expect(directives).toContain("frame-ancestors 'none'");
      expect(directives).toContain(
        turnstile
          ? "script-src 'self' https://challenges.cloudflare.com"
          : "script-src 'self'",
      );
      expect(directives.filter((d) => d.startsWith('frame-src'))).toEqual(
        turnstile ? ['frame-src https://challenges.cloudflare.com'] : [],
      );
      expect(response.headers.get('strict-transport-security')).toContain(
        'max-age=',
      );
      expect(response.headers.get('permissions-policy')).toBe(
        'camera=(), microphone=(), geolocation=()',
      );
      expect(response.headers.get('cache-control')).toBe(
        path.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      );
    }
  }
});

test('Cloudflare static assets have security and cache headers', () => {
  const headers = readFileSync(
    new URL('../../web/public/_headers', import.meta.url),
    'utf8',
  );
  for (const name of [
    'Content-Security-Policy:',
    'Strict-Transport-Security:',
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'Referrer-Policy: no-referrer',
    'Permissions-Policy: camera=(), microphone=(), geolocation=()',
    'Cache-Control: no-cache',
    'Cache-Control: public, max-age=31536000, immutable',
  ]) {
    expect(headers).toContain(name);
  }
  expect(headers).not.toContain('https://challenges.cloudflare.com');
});
