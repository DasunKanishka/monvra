import { randomUUID } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { clientIp } from './request-limits.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_limits_${randomUUID().replaceAll('-', '')}`;
let pool: pg.Pool;
let auth: ReturnType<typeof createAuth>;
let app: ReturnType<typeof createApp>;
const cookies: string[] = [];
const origin = 'http://127.0.0.1:5173';
const MiB = 1024 * 1024;

function makeApp() {
  return createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
  });
}

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  pool = new pg.Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
  auth = createAuth({
    database: pool,
    secret: 'test-only-better-auth-secret-value',
    baseURL: 'http://127.0.0.1:8787',
    rateLimit: false,
  });
  app = makeApp();
  for (const name of ['first', 'second']) {
    const response = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        email: `${name}@example.com`,
        password: 'correct-horse-battery',
      }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { id: string } };
    await pool.query(
      'UPDATE "user" SET "twoFactorEnabled" = true WHERE id = $1',
      [body.user.id],
    );
    await pool.query(
      'UPDATE "session" SET "twoFactorVerified" = true WHERE "userId" = $1',
      [body.user.id],
    );
    cookies.push(
      response.headers
        .getSetCookie()
        .map((value) => value.split(';', 1)[0])
        .join('; '),
    );
  }
}, 30000);

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
});

function streamRequest(path: string, size: number, declared?: number) {
  const body = new Uint8Array(size).fill(32);
  body[0] = 123;
  body[size - 1] = 125;
  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= body.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + 256 * 1024, body.length);
      controller.enqueue(body.subarray(offset, end));
      offset = end;
    },
  });
  const headers: Record<string, string> = {
    origin,
    cookie: cookies[1]!,
    'content-type': 'application/json',
  };
  if (declared !== undefined) headers['content-length'] = String(declared);
  return new Request(`http://127.0.0.1:8787${path}`, {
    method: 'POST',
    headers,
    body: stream,
    duplex: 'half',
  } as RequestInit);
}

test.each([
  ['/api/ledger/accounts', 2 * MiB],
  ['/api/import/migration/preview', 12 * MiB],
])(
  'limits streamed and declared bodies for %s',
  async (path, limit) => {
    await pool.query('DELETE FROM operation_rate_limit');
    const exact = await app.fetch(streamRequest(path, limit));
    expect(exact.status).not.toBe(413);
    expect(exact.status).toBe(400);

    const streamed = await app.fetch(streamRequest(path, limit + 1));
    expect(streamed.status).toBe(413);

    const declared = await app.fetch(streamRequest(path, limit + 1, limit + 1));
    expect(declared.status).toBe(413);

    const understated = await app.fetch(streamRequest(path, limit + 1, 2));
    expect(understated.status).toBe(413);
  },
  30000,
);

test('expensive operations share a persistent per-user rate limit', async () => {
  await pool.query('DELETE FROM operation_rate_limit');
  const paths = [
    '/api/import/preview',
    '/api/import/migration/preview',
    '/api/reports/overview',
    '/api/account/export',
  ];
  for (let index = 0; index < 30; index++) {
    const path = paths[index % paths.length]!;
    const post = path.startsWith('/api/import/');
    const response = await (index % 2 ? makeApp() : app).request(path, {
      method: post ? 'POST' : 'GET',
      headers: {
        origin,
        cookie: cookies[0]!,
        ...(post ? { 'content-type': 'application/json' } : {}),
      },
      ...(post ? { body: '{}' } : {}),
    });
    expect(response.status, `${index} ${path}`).not.toBe(429);
    await response.arrayBuffer();
  }
  const limited = await makeApp().request('/api/account/export', {
    headers: { cookie: cookies[0]! },
  });
  expect(limited.status).toBe(429);
  const retry = Number(limited.headers.get('retry-after'));
  expect(retry).toBeGreaterThanOrEqual(1);
  expect(retry).toBeLessThanOrEqual(60);

  const other = await app.request('/api/account/export', {
    headers: { cookie: cookies[1]! },
  });
  expect(other.status).toBe(200);

  await pool.query(
    `UPDATE operation_rate_limit SET "windowStart" = CURRENT_TIMESTAMP - interval '61 seconds'`,
  );
  const reset = await app.request('/api/account/export', {
    headers: { cookie: cookies[0]! },
  });
  expect(reset.status).toBe(200);
}, 30000);

test('client IP trusts only the socket, configured proxies, or Cloudflare', () => {
  const headers = new Headers({
    'x-forwarded-for': '198.51.100.9, 203.0.113.7',
    'cf-connecting-ip': '192.0.2.10',
    'x-monvra-client-ip': '192.0.2.99',
  });
  expect(clientIp(headers, { remoteAddress: '127.0.0.1' })).toBe('127.0.0.1');
  expect(
    clientIp(headers, {
      remoteAddress: '10.0.0.2',
      trustedProxies: ['10.0.0.0/8'],
    }),
  ).toBe('203.0.113.7');
  expect(
    clientIp(headers, {
      remoteAddress: '127.0.0.1',
      trustedProxies: ['10.0.0.0/8'],
    }),
  ).toBe('127.0.0.1');
  expect(clientIp(headers, { cloudflare: true })).toBe('192.0.2.10');
  expect(clientIp(headers, {})).toBeNull();
});

test('authentication receives only the derived client IP', async () => {
  const spy = vi.spyOn(auth, 'handler').mockImplementation(async (request) =>
    Response.json({
      internal: request.headers.get('x-monvra-client-ip'),
      forwarded: request.headers.get('x-forwarded-for'),
      cloudflare: request.headers.get('cf-connecting-ip'),
    }),
  );
  try {
    const response = await app.fetch(
      new Request('http://127.0.0.1:8787/api/auth/get-session', {
        headers: {
          'x-forwarded-for': '198.51.100.1',
          'cf-connecting-ip': '198.51.100.2',
          'x-monvra-client-ip': '198.51.100.3',
        },
      }),
      { incoming: { socket: { remoteAddress: '::ffff:127.0.0.1' } } },
    );
    expect(await response.json()).toEqual({
      internal: '127.0.0.1',
      forwarded: null,
      cloudflare: null,
    });
  } finally {
    spy.mockRestore();
  }
});
