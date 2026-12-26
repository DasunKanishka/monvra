import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPostgresPersistence, migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { createBackup, verifyBackupFile } from './backup.js';
import { restoreBackup } from './restore.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const suffix = randomUUID().replaceAll('-', '');
const sourceName = `monvra_restore_source_${suffix}`;
const targetName = `monvra_restore_target_${suffix}`;
const urlFor = (name: string) => {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
};
const sourceUrl = urlFor(sourceName);
const targetUrl = urlFor(targetName);
const secret = 'q7Vb2nR9xL4mK8sD3fH6jP1zC5wY0tUa';
const password = 'correct-horse-battery';
const key = randomBytes(32).toString('hex');
let source: pg.Pool;
let target: pg.Pool;
let directory: string;
let backup: string;
let totpSecret: string;
let oldCookie: string;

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

function env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    MONVRA_ENV: 'test',
    DATABASE_URL: sourceUrl,
    MONVRA_RESTORE_DATABASE_URL: targetUrl,
    MONVRA_BACKUP_KEY: key,
    MONVRA_BACKUP_DIR: directory,
    BETTER_AUTH_SECRET: secret,
    ...extra,
  };
}

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${sourceName}`);
  await admin.query(`CREATE DATABASE ${targetName}`);
  source = new pg.Pool({ connectionString: sourceUrl });
  target = new pg.Pool({ connectionString: targetUrl });
  await migratePostgres(source);
  directory = await mkdtemp(join(tmpdir(), 'monvra-restore-test-'));

  const request = application(source);
  const registered = await request('/api/auth/sign-up/email', {
    name: 'Synthetic Owner',
    email: 'owner@example.com',
    password,
  });
  expect(registered.status).toBe(200);
  const enabled = await request(
    '/api/auth/two-factor/enable',
    { password, method: 'totp' },
    cookies(registered),
  );
  expect(enabled.status).toBe(200);
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  totpSecret = new URL(totpURI).searchParams.get('secret')!;
  const verified = await request(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(totpSecret) },
    cookies(enabled) || cookies(registered),
  );
  expect(verified.status).toBe(200);
  oldCookie = cookies(verified);
  const account = await request(
    '/api/ledger/accounts',
    { name: 'Cash', kind: 'cash', currency: 'LKR' },
    oldCookie,
  );
  expect(account.status).toBeLessThan(300);
  const accountData = (await account.json()) as {
    id?: string;
    account?: { id: string };
  };
  const accountId = accountData.id ?? accountData.account?.id;
  const transaction = await request(
    '/api/ledger/transactions',
    {
      date: '2026-12-23',
      kind: 'expense',
      accountId,
      amountMinor: 2500,
      currency: 'LKR',
    },
    oldCookie,
  );
  expect(transaction.status).toBeLessThan(300);
  const userId = (await source.query<{ id: string }>('SELECT id FROM "user"'))
    .rows[0]!.id;
  await source.query(
    `INSERT INTO verification (id, identifier, value, "expiresAt")
     VALUES ('challenge', 'challenge', 'pending', CURRENT_TIMESTAMP + interval '1 day')`,
  );
  await source.query(
    `INSERT INTO business_profile (id, "userId", name, "defaultCurrency")
     VALUES ('business', $1, 'Synthetic business', 'LKR')`,
    [userId],
  );
  await source.query(
    `INSERT INTO budget_period (id, "userId", "startOn", "endOn", currency, status)
     VALUES ('budget', $1, '2026-12-01', '2026-12-31', 'LKR', 'open')`,
    [userId],
  );
  const created = await createBackup(env());
  backup = join(directory, created.name);
}, 30000);

beforeEach(async () => {
  await target.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
});

afterAll(async () => {
  await source?.end();
  await target?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${sourceName} WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS ${targetName} WITH (FORCE)`);
  await admin.end();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function tables(pool: pg.Pool): Promise<string[]> {
  return (
    await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    )
  ).rows.map((row) => row.tablename);
}

test('restores all records, clears sessions, and allows password and TOTP sign-in', async () => {
  const result = await restoreBackup(env(), backup);
  expect(result.tables).toBeGreaterThan(50);
  expect(await tables(target)).toEqual(await tables(source));
  for (const table of await tables(source)) {
    const quoted = `"${table.replaceAll('"', '""')}"`;
    const original = await source.query(
      `SELECT to_jsonb(t) AS row FROM ${quoted} t ORDER BY to_jsonb(t)::text`,
    );
    const restored = await target.query(
      `SELECT to_jsonb(t) AS row FROM ${quoted} t ORDER BY to_jsonb(t)::text`,
    );
    if (table === 'session' || table === 'verification') {
      expect(restored.rows).toEqual([]);
      expect(original.rows.length).toBeGreaterThan(0);
    } else if (table === 'backup_status') {
      const metadata = await verifyBackupFile(backup, env().MONVRA_BACKUP_KEY!);
      const status = await target.query('SELECT * FROM backup_status');
      expect(status.rows).toEqual([
        {
          id: 1,
          lastAttemptAt: new Date(metadata.createdAt),
          lastOutcome: 'success',
          lastSuccessAt: new Date(metadata.createdAt),
        },
      ]);
    } else {
      expect(restored.rows, table).toEqual(original.rows);
    }
  }

  const request = application(target);
  expect(
    (await request('/api/ledger/accounts', undefined, oldCookie)).status,
  ).toBe(401);
  const signedIn = await request('/api/auth/sign-in/email', {
    email: 'owner@example.com',
    password,
  });
  expect(signedIn.status).toBe(200);
  const verified = await request(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(totpSecret) },
    cookies(signedIn),
  );
  expect(verified.status).toBe(200);
  expect(
    (await request('/api/ledger/accounts', undefined, cookies(verified)))
      .status,
  ).toBe(200);
});

test('refuses the live database, including aliases, and non-empty targets', async () => {
  await expect(
    restoreBackup(env({ MONVRA_RESTORE_DATABASE_URL: sourceUrl }), backup),
  ).rejects.toThrow(/live database/i);
  const alias = new URL(sourceUrl);
  alias.hostname = alias.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
  await expect(
    restoreBackup(
      env({ MONVRA_RESTORE_DATABASE_URL: alias.toString() }),
      backup,
    ),
  ).rejects.toThrow(/live database/i);

  await target.query('CREATE TABLE existing_data (value text)');
  await target.query("INSERT INTO existing_data VALUES ('keep')");
  await expect(restoreBackup(env(), backup)).rejects.toThrow(/empty/i);
  expect((await target.query('SELECT value FROM existing_data')).rows).toEqual([
    { value: 'keep' },
  ]);
});

test('rejects invalid backups before writing and removes temporary files', async () => {
  const original = await readFile(backup);
  const changed = Buffer.from(original);
  changed[changed.length - 20] = changed[changed.length - 20]! ^ 1;
  const incompatible = Buffer.from(original);
  incompatible[8] = 2;
  const path = join(directory, 'invalid.mvbackup');
  const before = (await readdir(tmpdir())).filter((name) =>
    name.startsWith('monvra-restore-'),
  );

  await expect(
    restoreBackup(
      env({ MONVRA_BACKUP_KEY: randomBytes(32).toString('hex') }),
      backup,
    ),
  ).rejects.toThrow();
  for (const data of [
    changed,
    original.subarray(0, original.length - 5),
    incompatible,
  ]) {
    await writeFile(path, data);
    await expect(restoreBackup(env(), path)).rejects.toThrow();
  }
  expect(await tables(target)).toEqual([]);
  const after = (await readdir(tmpdir())).filter((name) =>
    name.startsWith('monvra-restore-'),
  );
  expect(after.filter((name) => !before.includes(name))).toEqual([]);
});

test('rejects unknown schema versions and rolls back unbalanced restored journals', async () => {
  await source.query(
    "INSERT INTO schema_migrations (id) VALUES ('9999_future')",
  );
  try {
    const future = await createBackup(env());
    await expect(
      restoreBackup(env(), join(directory, future.name)),
    ).rejects.toThrow(/schema/i);
  } finally {
    await source.query(
      "DELETE FROM schema_migrations WHERE id = '9999_future'",
    );
  }
  expect(await tables(target)).toEqual([]);

  const posting = (
    await source.query<{ id: string; amountMinor: string }>(
      'SELECT id, "amountMinor" FROM posting LIMIT 1',
    )
  ).rows[0]!;
  await source.query(
    'UPDATE posting SET "amountMinor" = "amountMinor" + 1 WHERE id = $1',
    [posting.id],
  );
  try {
    const unbalanced = await createBackup(env());
    await expect(
      restoreBackup(env(), join(directory, unbalanced.name)),
    ).rejects.toThrow(/restore/i);
    expect(await tables(target)).toEqual([]);
  } finally {
    await source.query('UPDATE posting SET "amountMinor" = $2 WHERE id = $1', [
      posting.id,
      posting.amountMinor,
    ]);
  }
});
