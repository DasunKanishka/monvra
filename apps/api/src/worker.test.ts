import { expect, test, vi } from 'vitest';
import worker from './worker.js';

test('API routes fail closed when the Better Auth secret is missing', async () => {
  const response = await worker.fetch(
    new Request('https://monvra.example/health'),
    { MONVRA_ENV: 'test' },
  );
  expect(response.status).toBe(503);
});

test('GET /health stays on the API when static assets are bound', async () => {
  const assetsFetch = vi.fn(async () => new Response('asset'));
  const response = await worker.fetch(
    new Request('https://monvra.example/health'),
    {
      ...workerEnv(),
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

import { randomBytes, randomUUID } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll } from 'vitest';

// One value for the whole file: sessions signed in one request must verify
// in the next.
const secret = randomBytes(32).toString('hex');

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_worker_${randomUUID().replaceAll('-', '')}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
let pool: pg.Pool;

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  pool = new pg.Pool({ connectionString: databaseUrl.toString() });
});

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
});

const workerEnv = () => ({
  MONVRA_ENV: 'test',
  BETTER_AUTH_SECRET: secret,
  BETTER_AUTH_URL: 'http://127.0.0.1:8787',
  DATABASE_URL: databaseUrl.toString(),
});

test('Worker fails closed without database or authentication configuration', async () => {
  for (const env of [
    { MONVRA_ENV: 'production' },
    {
      MONVRA_ENV: 'production',
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_URL: 'https://money.example.com',
      MONVRA_OWNER_EMAIL: 'owner@example.com',
    },
  ]) {
    const response = await worker.fetch(
      new Request('https://money.example.com/api/ledger/accounts'),
      env,
    );
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('postgres');
  }
});

test('Worker uses a separate PostgreSQL pool per request and closes it', async () => {
  const created = vi.spyOn(pg.Pool.prototype, 'connect');
  const ended = vi.spyOn(pg.Pool.prototype, 'end');
  try {
    const pending = await worker.fetch(
      new Request('http://127.0.0.1:8787/health/ready'),
      workerEnv(),
    );
    expect(pending.status).toBe(503);
    await migratePostgres(pool);
    ended.mockClear();

    const ready = await worker.fetch(
      new Request('http://127.0.0.1:8787/health/ready'),
      workerEnv(),
    );
    expect(ready.status).toBe(200);

    const registered = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/sign-up/email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://127.0.0.1:5173',
        },
        body: JSON.stringify({
          name: 'Synthetic',
          email: 'worker@example.com',
          password: 'correct-horse-battery',
        }),
      }),
      workerEnv(),
    );
    expect(registered.status).toBe(200);
    expect(ended).toHaveBeenCalledTimes(2);
    expect(created.mock.contexts[0]).not.toBe(
      ended.mock.contexts[ended.mock.contexts.length - 1],
    );

    const ledger = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ledger/accounts'),
      workerEnv(),
    );
    expect(ledger.status).toBe(401);
  } finally {
    created.mockRestore();
    ended.mockRestore();
  }
});

test('Worker requires Hyperdrive query caching to be disabled', async () => {
  const { DATABASE_URL, ...rest } = workerEnv();
  const env = { ...rest, HYPERDRIVE: { connectionString: DATABASE_URL } };
  const refused = await worker.fetch(
    new Request('http://127.0.0.1:8787/health/ready'),
    env,
  );
  expect(refused.status).toBe(503);
  const allowed = await worker.fetch(
    new Request('http://127.0.0.1:8787/health/ready'),
    { ...env, MONVRA_HYPERDRIVE_CACHING_DISABLED: 'true' },
  );
  expect(allowed.status).toBe(200);
});
