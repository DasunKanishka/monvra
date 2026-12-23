import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const secret = 'test-only-better-auth-secret-value';
const pool = new Pool({ connectionString: databaseUrl });

afterAll(async () => {
  await pool.end();
});

test('registers a user and stores a hashed credential', async () => {
  await migratePostgres(pool);

  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    secureCookies: false,
  });
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    auth,
  });

  const email = `owner-${Date.now()}@example.com`;
  const password = 'correct-horse-battery';
  const response = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://127.0.0.1:5173',
    },
    body: JSON.stringify({
      name: 'Owner',
      email,
      password,
    }),
  });

  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user?: { email?: string; locale?: string; primaryCurrency?: string };
  };
  expect(payload.user?.email).toBe(email);
  expect(payload.user?.locale).toBe('en');
  expect(payload.user?.primaryCurrency).toBe('LKR');

  const stored = await pool.query<{ password: string | null }>(
    'SELECT password FROM "account" WHERE "accountId" = (SELECT id FROM "user" WHERE email = $1)',
    [email],
  );
  expect(stored.rows[0]?.password).toBeTruthy();
  expect(stored.rows[0]?.password).not.toBe(password);
});
