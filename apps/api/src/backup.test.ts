import { randomBytes, randomUUID } from 'node:crypto';
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migratePostgres, POSTGRES_MIGRATIONS } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBackup, verifyBackupFile } from './backup.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_backup_${randomUUID().replaceAll('-', '')}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
let pool: pg.Pool;
let directory: string;
const key = randomBytes(32).toString('base64');
const authSecret = 'synthetic-authentication-secret-for-backup-tests';

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  pool = new pg.Pool({ connectionString: databaseUrl.toString() });
  await migratePostgres(pool);
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified")
     VALUES ('synthetic', 'Synthetic backup person', 'backup@example.com', false)`,
  );
});

beforeEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = await mkdtemp(join(tmpdir(), 'monvra-backup-test-'));
});

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
  if (directory) await rm(directory, { recursive: true, force: true });
});

function env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    MONVRA_ENV: 'test',
    DATABASE_URL: databaseUrl.toString(),
    MONVRA_BACKUP_KEY: key,
    MONVRA_BACKUP_DIR: directory,
    BETTER_AUTH_SECRET: authSecret,
    ...extra,
  };
}

test('creates and verifies private encrypted backups with unique nonces', async () => {
  const first = await createBackup(env());
  const second = await createBackup(env());
  const a = await readFile(join(directory, first.name));
  const b = await readFile(join(directory, second.name));
  expect(a.includes(Buffer.from('PGDMP'))).toBe(false);
  expect(a.includes(Buffer.from('backup@example.com'))).toBe(false);
  expect(a.includes(Buffer.from(key))).toBe(false);
  expect(a.includes(Buffer.from(authSecret))).toBe(false);
  const nonce = (data: Buffer) => {
    const start = 13 + data.readUInt32BE(9);
    return data.subarray(start, start + 12).toString('hex');
  };
  expect(nonce(a)).not.toBe(nonce(b));
  expect((await stat(join(directory, first.name))).mode & 0o777).toBe(0o600);
  const verified = await verifyBackupFile(join(directory, first.name), key);
  expect(verified.migrations).toEqual(
    POSTGRES_MIGRATIONS.map((migration) => migration.id),
  );
  expect((await readdir(directory)).sort()).toEqual(
    [first.name, second.name].sort(),
  );
});

test('rejects missing, invalid, or reused backup keys', async () => {
  for (const invalid of ['', 'short']) {
    await expect(
      createBackup(env({ MONVRA_BACKUP_KEY: invalid })),
    ).rejects.toThrow('MONVRA_BACKUP_KEY');
  }
  await expect(createBackup(env({ BETTER_AUTH_SECRET: key }))).rejects.toThrow(
    'MONVRA_BACKUP_KEY',
  );
  expect(await readdir(directory)).toEqual([]);
});

test('preserves existing backups when the storage cap is exceeded', async () => {
  const first = await createBackup(env());
  const original = await readFile(join(directory, first.name));
  await expect(
    createBackup(
      env({ MONVRA_BACKUP_MAX_BYTES: String(original.length + 100) }),
    ),
  ).rejects.toThrow(/storage cap/i);
  expect(await readdir(directory)).toEqual([first.name]);
  expect(await readFile(join(directory, first.name))).toEqual(original);
});

test('removes incomplete backups when the database dump fails', async () => {
  await writeFile(join(directory, 'unrelated.txt'), 'keep');
  const missing = new URL(databaseUrl);
  missing.pathname = '/monvra_missing_database';
  await expect(
    createBackup(env({ DATABASE_URL: missing.toString() })),
  ).rejects.toThrow();

  const fake = await mkdtemp(join(tmpdir(), 'monvra-fake-dump-'));
  try {
    await writeFile(
      join(fake, 'pg_dump'),
      '#!/bin/sh\nprintf PGDMP\nexit 1\n',
      { mode: 0o700 },
    );
    await expect(
      createBackup(env({ PATH: `${fake}:${process.env.PATH ?? ''}` })),
    ).rejects.toThrow(/pg_dump/);
  } finally {
    await rm(fake, { recursive: true, force: true });
  }
  expect(await readdir(directory)).toEqual(['unrelated.txt']);
});

test('detects wrong keys, tampering, truncation, and incompatible formats', async () => {
  const backup = await createBackup(env());
  const path = join(directory, backup.name);
  const original = await readFile(path);
  await expect(
    verifyBackupFile(path, randomBytes(32).toString('base64')),
  ).rejects.toThrow();

  const changed = Buffer.from(original);
  changed[changed.length - 20] = changed[changed.length - 20]! ^ 1;
  const incompatible = Buffer.from(original);
  incompatible[8] = 99;
  for (const data of [
    changed,
    original.subarray(0, original.length - 1),
    original.subarray(0, 12),
    incompatible,
  ]) {
    await writeFile(path, data);
    await expect(verifyBackupFile(path, key)).rejects.toThrow();
  }
});
