import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPostgresPersistence, migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { createBackup } from './backup.js';
import { runOperations } from './operations.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_backup_status_${randomUUID().replaceAll('-', '')}`;
const url = new URL(adminUrl);
url.pathname = `/${databaseName}`;
const secret = 'q7Vb2nR9xL4mK8sD3fH6jP1zC5wY0tUa';
const password = 'correct-horse-battery';
let pool: pg.Pool;
let directory: string;

function cookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';', 1)[0]!)
    .filter((cookie) => cookie.split('=')[1])
    .join('; ');
}

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.replace(/=+$/g, '').toUpperCase();
  let bits = '';
  for (const character of cleaned) {
    const value = alphabet.indexOf(character);
    if (value === -1) {
      throw new Error('Invalid base32 secret');
    }
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes = bits.match(/.{8}/g)?.map((chunk) => Number.parseInt(chunk, 2));
  return Buffer.from(bytes ?? []);
}

function totpCode(secretBase32: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', decodeBase32(secretBase32))
    .update(buffer)
    .digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

function application(pool: pg.Pool) {
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    secureCookies: false,
    rateLimit: false,
  });
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: createPostgresPersistence(pool),
    auth,
    database: pool,
  });
  return (path: string, body?: unknown, cookie = '') =>
    app.request(`http://127.0.0.1:8787${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin: 'http://127.0.0.1:5173',
        cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  pool = new pg.Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
  directory = await mkdtemp(join(tmpdir(), 'monvra-backup-status-'));
});

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function enroll(email: string) {
  const request = application(pool);
  const registered = await request('/api/auth/sign-up/email', {
    name: 'Synthetic',
    email,
    password,
  });
  expect(registered.status).toBe(200);
  const enabled = await request(
    '/api/auth/two-factor/enable',
    { password, method: 'totp' },
    cookies(registered),
  );
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const verified = await request(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(new URL(totpURI).searchParams.get('secret')!) },
    cookies(enabled) || cookies(registered),
  );
  expect(verified.status).toBe(200);
  return cookies(verified);
}

test('only the enrolled owner can read backup status and warnings follow backup outcomes', async () => {
  const owner = await enroll('owner@example.com');
  const other = await enroll('other@example.com');
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    rateLimit: false,
  });
  const app = createApp({
    env: {
      MONVRA_ENV: 'production',
      MONVRA_OWNER_EMAIL: 'owner@example.com',
    },
    persistence: createPostgresPersistence(pool),
    auth,
    database: pool,
  });
  const status = (cookie = '') =>
    app.request('/api/backup-status', { headers: { cookie } });

  expect((await status()).status).toBe(401);
  expect((await status(other)).status).toBe(403);
  expect(await (await status(owner)).json()).toMatchObject({
    warning: true,
    state: 'overdue',
    lastSuccessAt: null,
  });

  const env = {
    ...process.env,
    MONVRA_ENV: 'test',
    DATABASE_URL: url.toString(),
    MONVRA_BACKUP_KEY: randomBytes(32).toString('hex'),
    MONVRA_BACKUP_DIR: directory,
  };
  await createBackup(env);
  expect(await (await status(owner)).json()).toMatchObject({
    warning: false,
    state: 'healthy',
  });

  await expect(
    createBackup({ ...env, MONVRA_BACKUP_MAX_BYTES: '1' }),
  ).rejects.toThrow();
  const failed = await status(owner);
  expect(failed.headers.get('cache-control')).toBe('no-store');
  const failedBody = await failed.json();
  expect(failedBody).toMatchObject({ warning: true, state: 'failed' });

  const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  try {
    await runOperations(['status'], env);
    expect(JSON.parse(String(log.mock.calls[0]![0]))).toEqual(failedBody);
  } finally {
    log.mockRestore();
  }

  await createBackup(env);
  expect(await (await status(owner)).json()).toMatchObject({
    warning: false,
    state: 'healthy',
  });

  await pool.query(
    `UPDATE backup_status SET "lastSuccessAt" = CURRENT_TIMESTAMP - interval '37 hours'`,
  );
  expect(await (await status(owner)).json()).toMatchObject({
    warning: true,
    state: 'overdue',
  });
}, 30000);
