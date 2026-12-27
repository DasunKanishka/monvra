import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { withStaticWeb } from './static-web.js';

let directory: string;
let root: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'monvra-static-'));
  root = join(directory, 'web');
  await mkdir(join(root, 'assets'), { recursive: true });
  await writeFile(
    join(root, 'index.html'),
    '<!doctype html><title>Monvra</title>',
  );
  await writeFile(join(root, 'assets', 'app-123.js'), 'console.log(1)');
  await writeFile(join(root, 'manifest.webmanifest'), '{"name":"Monvra"}');
  await writeFile(join(root, 'sw.js'), 'self;');
  await writeFile(join(directory, 'secret.txt'), 'private');
  await symlink(join(directory, 'secret.txt'), join(root, 'linked.txt'));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

test('serves the web app and assets while preserving API responses', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });
  const handler = withStaticWeb(app.fetch, root);
  const get = (path: string, method = 'GET') =>
    handler(new Request(`http://localhost${path}`, { method }));

  for (const path of ['/', '/accounts', '/index.html']) {
    const response = await get(path);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(await response.text()).toContain('Monvra');
  }
  const script = await get('/assets/app-123.js');
  expect(script.headers.get('content-type')).toContain('javascript');
  expect(script.headers.get('cache-control')).toContain('immutable');
  const manifest = await get('/manifest.webmanifest');
  expect(manifest.headers.get('content-type')).toContain(
    'application/manifest+json',
  );
  expect((await get('/sw.js')).headers.get('cache-control')).toBe('no-cache');

  const head = await get('/assets/app-123.js', 'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');

  for (const path of ['/api', '/api/unknown', '/api/unknown.js', '/health/x']) {
    const response = await get(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: 'not_found', message: 'Route not found' },
    });
  }
  for (const path of [
    '/assets/missing.js',
    '/assets/missing',
    '/missing.png',
    '/linked.txt',
    '/%2e%2e%2fsecret.txt',
    '/%5c..%5csecret.txt',
    '/%00',
    '/%zz',
    '/.env',
  ]) {
    expect((await get(path)).status, path).toBe(404);
  }
  expect((await get('/accounts', 'POST')).status).toBe(404);
  expect((await get('/health')).status).toBe(200);
});

test('readiness fails without a database while liveness remains available', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'production' },
    persistence: { health: async () => 'down' },
    requireCurrentMigrations: true,
  });
  const ready = await app.request('/health/ready');
  expect(ready.status).toBe(503);
  expect(ready.headers.get('cache-control')).toBe('no-store');
  expect(await ready.json()).toEqual({ ok: false });
  expect((await app.request('/health')).status).toBe(200);
});

test('production web responses include security headers and configured Turnstile origins', async () => {
  for (const turnstileEnabled of [false, true]) {
    const handler = withStaticWeb(() => new Response('api'), root, {
      production: true,
      turnstileEnabled,
    });
    for (const path of [
      '/',
      '/accounts',
      '/sw.js',
      '/assets/app-123.js',
      '/missing.png',
    ]) {
      const response = await handler(
        new Request(`https://money.example.com${path}`),
      );
      // Whole directives are compared: a substring match would also accept
      // a look-alike host such as challenges.cloudflare.com.attacker.example.
      const directives = (
        response.headers.get('content-security-policy') ?? ''
      ).split('; ');
      expect(directives).toContain("default-src 'self'");
      expect(directives).toContain(
        turnstileEnabled
          ? "script-src 'self' https://challenges.cloudflare.com"
          : "script-src 'self'",
      );
      expect(directives.filter((d) => d.startsWith('frame-src'))).toEqual(
        turnstileEnabled ? ['frame-src https://challenges.cloudflare.com'] : [],
      );
      expect(response.headers.get('strict-transport-security')).toContain(
        'max-age=',
      );
      expect(response.headers.get('permissions-policy')).toBe(
        'camera=(), microphone=(), geolocation=()',
      );
      expect(response.headers.get('cache-control')).toBe(
        path === '/assets/app-123.js'
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      );
    }
  }
});
