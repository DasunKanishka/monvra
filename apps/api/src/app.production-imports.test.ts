import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPostgresPersistence, migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { upgradeDatabase } from './operations.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_production_imports_${randomUUID().replaceAll('-', '')}`;
const url = new URL(adminUrl);
url.pathname = `/${databaseName}`;
const secret = 'q7Vb2nR9xL4mK8sD3fH6jP1zC5wY0tUa';
const password = 'correct-horse-battery';
let pool: pg.Pool;
let directory: string;
let filesDirectory: string;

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
  directory = await mkdtemp(join(tmpdir(), 'monvra-production-imports-'));
  filesDirectory = join(directory, 'files');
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

const csv = 'Date,Amount,Description\n2026-12-23,-25.00,Market\n';
const firefly = {
  source: 'firefly',
  files: [
    {
      name: 'transactions.csv',
      contents:
        'type,currency_code,amount,date,description,source_name,source_type,destination_name,destination_type,category,budget,bill,tags,notes\n' +
        'Withdrawal,LKR,-25.00,2026-12-23T10:00:00+05:30,Market,Cash tin,Asset account,Expense account,Expense account,Food,,,,\n',
    },
  ],
};

function production() {
  const app = createApp({
    env: { MONVRA_ENV: 'production', MONVRA_OWNER_EMAIL: 'owner@example.com' },
    persistence: createPostgresPersistence(pool),
    auth: createAuth({
      database: pool,
      secret,
      baseURL: 'http://127.0.0.1:8787',
      rateLimit: false,
    }),
    database: pool,
  });
  return (path: string, body?: unknown, cookie = '') =>
    app.request(`http://127.0.0.1:8787${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin: 'http://127.0.0.1:8787',
        cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

test('production persists, expires, and deletes pending imports and migrates legacy files', async () => {
  const cookie = await enroll('owner@example.com');
  let request = production();
  const call = async (path: string, body?: unknown) => {
    const response = await request(path, body, cookie);
    return {
      status: response.status,
      data: (await response.json()) as { id: string; status: string },
    };
  };
  const userId = (await pool.query<{ id: string }>('SELECT id FROM "user"'))
    .rows[0]!.id;
  const workspace = `personal-${userId}`;

  const migration = await call('/api/import/migration/preview', firefly);
  expect(migration.status, JSON.stringify(migration.data)).toBe(200);
  const migrationKey = `migrations/${workspace}/${migration.data.id}`;

  // Simulate a pending file left by the previous filesystem-based release.
  const legacyPath = join(filesDirectory, migrationKey);
  await mkdir(join(filesDirectory, 'migrations', workspace), {
    recursive: true,
  });
  await writeFile(legacyPath, JSON.stringify(firefly));
  await pool.query('DELETE FROM temporary_files WHERE key = $1', [
    migrationKey,
  ]);

  const role = `monvra_files_${randomUUID().replaceAll('-', '')}`;
  const rolePassword = randomBytes(24).toString('hex');
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${rolePassword}'`);
  try {
    await admin.query(`GRANT ALL ON DATABASE ${databaseName} TO ${role}`);
    await pool.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${role}`);
    await pool.query(`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${role}`);
    const productionUrl = new URL(url);
    productionUrl.username = role;
    productionUrl.password = rolePassword;
    const env = {
      ...process.env,
      MONVRA_ENV: 'production',
      MONVRA_PRIVATE_DATABASE: 'true',
      DATABASE_URL: productionUrl.toString(),
      MONVRA_FILES_DIR: filesDirectory,
      MONVRA_BACKUP_DIR: join(directory, 'backups'),
      MONVRA_BACKUP_KEY: randomBytes(32).toString('hex'),
    };

    await pool.query(
      `INSERT INTO temporary_files (key, "userId", "workspaceId", "migrationBatchId", contents)
       VALUES ($1, $2, $3, $4, convert_to('conflicting', 'UTF8'))`,
      [migrationKey, userId, workspace, migration.data.id],
    );
    await expect(upgradeDatabase(env)).rejects.toThrow();
    expect(await readFile(legacyPath, 'utf8')).toBe(JSON.stringify(firefly));
    await pool.query('DELETE FROM temporary_files WHERE key = $1', [
      migrationKey,
    ]);

    await upgradeDatabase(env);
    expect(existsSync(legacyPath)).toBe(false);
    expect(
      (
        await pool.query(
          `SELECT convert_from(contents, 'UTF8') AS contents FROM temporary_files WHERE key = $1`,
          [migrationKey],
        )
      ).rows,
    ).toEqual([{ contents: JSON.stringify(firefly) }]);
  } finally {
    await pool.query(`DROP OWNED BY ${role}`);
    await admin.query(`DROP ROLE ${role}`);
  }

  request = production();
  expect(
    (await call(`/api/import/migration/${migration.data.id}/discard`, {}))
      .status,
  ).toBe(200);

  const expiredMigration = await call('/api/import/migration/preview', firefly);
  expect(expiredMigration.status).toBe(200);
  await pool.query(
    `UPDATE migration_batch SET "createdAt" = CURRENT_TIMESTAMP - interval '8 days' WHERE id = $1`,
    [expiredMigration.data.id],
  );
  expect(
    (await call(`/api/import/migration/${expiredMigration.data.id}/commit`, {}))
      .status,
  ).toBe(400);
  expect(
    (
      await pool.query('SELECT status FROM migration_batch WHERE id = $1', [
        expiredMigration.data.id,
      ])
    ).rows[0],
  ).toEqual({ status: 'expired' });

  const committedMigration = await call(
    '/api/import/migration/preview',
    firefly,
  );
  expect(
    (
      await call(
        `/api/import/migration/${committedMigration.data.id}/commit`,
        {},
      )
    ).status,
  ).toBe(200);
  expect((await pool.query('SELECT key FROM temporary_files')).rows).toEqual(
    [],
  );

  const account = await call('/api/ledger/accounts', {
    name: 'Cash',
    kind: 'cash',
    currency: 'LKR',
  });
  expect(account.status).toBe(200);
  const preview = async (description: string) => {
    const result = await call('/api/import/preview', {
      accountId: account.data.id,
      parser: 'csv',
      contents: csv.replace('Market', description),
      mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
    });
    expect(result.status).toBe(200);
    return result.data.id;
  };

  const first = await preview('First');
  request = production();
  expect((await call(`/api/import/batches/${first}/commit`, {})).status).toBe(
    200,
  );
  const second = await preview('Second');
  expect((await call(`/api/import/batches/${second}/discard`, {})).status).toBe(
    200,
  );

  const expired = await preview('Expired');
  await pool.query(
    `UPDATE import_batch SET "createdAt" = CURRENT_TIMESTAMP - interval '8 days' WHERE id = $1`,
    [expired],
  );
  expect((await call(`/api/import/batches/${expired}/commit`, {})).status).toBe(
    400,
  );
  expect((await call(`/api/import/batches/${expired}`)).data.status).toBe(
    'expired',
  );
  expect(
    (
      await pool.query(
        'SELECT id FROM ledger_transaction WHERE "importBatchId" = $1',
        [expired],
      )
    ).rows,
  ).toEqual([]);
  expect((await pool.query('SELECT key FROM temporary_files')).rows).toEqual(
    [],
  );

  await preview('Delete account');
  expect(
    (await pool.query('SELECT key FROM temporary_files')).rows,
  ).toHaveLength(1);
  expect(
    (
      await request(
        '/api/account/delete',
        { password: 'wrong-password' },
        cookie,
      )
    ).status,
  ).toBe(400);
  expect(
    (await pool.query('SELECT key FROM temporary_files')).rows,
  ).toHaveLength(1);
  expect(
    (await request('/api/account/delete', { password }, cookie)).status,
  ).toBe(200);
  expect((await pool.query('SELECT key FROM temporary_files')).rows).toEqual(
    [],
  );
}, 60000);
