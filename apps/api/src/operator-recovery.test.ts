import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { runOperatorRecovery } from './operator-recovery.js';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const pool = new Pool({ connectionString: databaseUrl });
const origin = 'http://127.0.0.1:5173';
const password = 'correct-horse-battery';

beforeAll(async () => {
  await migratePostgres(pool);
});

afterAll(async () => {
  await pool.end();
});

test('operator TOTP reset clears enrollment without an HTTP endpoint', async () => {
  const auth = createAuth({
    database: pool,
    secret: 'test-only-better-auth-secret-value',
    baseURL: 'http://127.0.0.1:8787',
    rateLimit: false,
  });
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
  });
  const email = `operator-${Date.now()}@example.com`;
  const registered = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ name: 'Owner', email, password }),
  });
  expect(registered.status).toBe(200);

  await runOperatorRecovery(['--email', email, '--reset-totp'], {
    DATABASE_URL: databaseUrl,
  });

  const stored = await pool.query<{ twoFactorEnabled: boolean | null }>(
    'SELECT "twoFactorEnabled" FROM "user" WHERE email = $1',
    [email],
  );
  expect(stored.rows[0]?.twoFactorEnabled).toBe(false);
});
