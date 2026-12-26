import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyMigrations,
  createPostgresMigrationClient,
  createPostgresPersistence,
  pendingPostgresMigrations,
  POSTGRES_MIGRATIONS,
} from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from './app.js';
import { BACKUP_LOCK, backupFileName, createBackup } from './backup.js';
import {
  retainedBackups,
  runScheduledBackup,
  upgradeDatabase,
} from './operations.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_operations_${randomUUID().replaceAll('-', '')}`;
const url = new URL(adminUrl);
url.pathname = `/${databaseName}`;
let pool: pg.Pool;
let directory: string;
const key = randomBytes(32).toString('hex');

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  pool = new pg.Pool({ connectionString: url.toString() });
});

beforeEach(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = await mkdtemp(join(tmpdir(), 'monvra-operations-test-'));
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
    DATABASE_URL: url.toString(),
    MONVRA_BACKUP_KEY: key,
    MONVRA_BACKUP_DIR: directory,
    ...extra,
  };
}

async function previousSchema() {
  const client = await pool.connect();
  try {
    await applyMigrations(
      createPostgresMigrationClient(client),
      POSTGRES_MIGRATIONS.slice(0, -1),
    );
  } finally {
    client.release();
  }
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified")
     VALUES ('synthetic', 'Synthetic', 'upgrade@example.com', false)`,
  );
}

test('initialises an empty database without requiring a backup', async () => {
  await upgradeDatabase(env({ MONVRA_BACKUP_KEY: '' }));
  expect(await pendingPostgresMigrations(pool)).toEqual([]);
  expect(await readdir(directory)).toEqual([]);
});

test('backs up an existing database before upgrading and preserves data', async () => {
  await previousSchema();
  await expect(upgradeDatabase(env({ MONVRA_BACKUP_KEY: '' }))).rejects.toThrow(
    'MONVRA_BACKUP_KEY',
  );
  expect(await pendingPostgresMigrations(pool)).toEqual([
    POSTGRES_MIGRATIONS.at(-1)!.id,
  ]);

  await upgradeDatabase(env());
  expect(await pendingPostgresMigrations(pool)).toEqual([]);
  expect((await pool.query('SELECT email FROM "user"')).rows).toEqual([
    { email: 'upgrade@example.com' },
  ]);
  const files = await readdir(directory);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatch(/^monvra-pre-upgrade-/);

  await upgradeDatabase(env());
  expect(await readdir(directory)).toEqual(files);
});

test('scheduled backups survive restarts and run once per day', async () => {
  await upgradeDatabase(env());
  const first = await runScheduledBackup(
    env(),
    new Date('2026-12-26T01:00:00Z'),
  );
  expect(first).not.toBeNull();
  expect(
    await runScheduledBackup(env(), new Date('2026-12-26T23:00:00Z')),
  ).toBeNull();
  expect(
    await runScheduledBackup(env(), new Date('2026-12-28T01:00:00Z')),
  ).not.toBeNull();
  expect(await readdir(directory)).toHaveLength(2);
});

test('retention keeps daily, weekly, and pre-upgrade backups and preserves unrelated files', async () => {
  await upgradeDatabase(env());
  const names: string[] = [];
  for (let day = 0; day < 40; day++) {
    const date = new Date(Date.UTC(2026, 10, 1 + day, 12));
    const name = backupFileName('daily', date);
    names.push(name);
    await writeFile(join(directory, name), 'old synthetic backup');
  }
  const upgrades: string[] = [];
  for (let day = 0; day < 5; day++) {
    const name = backupFileName(
      'pre-upgrade',
      new Date(Date.UTC(2026, 11, 1 + day, 12)),
    );
    upgrades.push(name);
    await writeFile(join(directory, name), 'old synthetic upgrade');
  }
  await writeFile(join(directory, 'personal-backup.mvbackup'), 'keep');

  await expect(
    runScheduledBackup(
      env({ MONVRA_BACKUP_KEY: '' }),
      new Date('2026-12-26T12:00:00Z'),
    ),
  ).rejects.toThrow();
  expect(await readdir(directory)).toHaveLength(46);

  const created = await runScheduledBackup(
    env(),
    new Date('2026-12-26T12:00:00Z'),
  );
  const remaining = await readdir(directory);
  const expected = retainedBackups([...names, ...upgrades, created!.name]);
  expect(remaining.sort()).toEqual(
    [...expected, 'personal-backup.mvbackup'].sort(),
  );
  expect(remaining).toContain(created!.name);
  expect(
    remaining.filter((name) => name.startsWith('monvra-pre-upgrade-')),
  ).toHaveLength(3);
  expect(remaining).not.toContain(names[0]);
  for (const name of names.slice(-6)) expect(remaining).toContain(name);
});

test('upgrades wait for the shared backup lock', async () => {
  const lock = new pg.Client({ connectionString: url.toString() });
  await lock.connect();
  try {
    await lock.query('SELECT pg_advisory_lock($1)', [BACKUP_LOCK]);
    let finished = false;
    const upgrade = upgradeDatabase(env()).then(() => {
      finished = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(finished).toBe(false);
    expect(await pendingPostgresMigrations(pool)).toHaveLength(
      POSTGRES_MIGRATIONS.length,
    );
    await lock.query('SELECT pg_advisory_unlock($1)', [BACKUP_LOCK]);
    await upgrade;
    expect(finished).toBe(true);
    await createBackup(env());
  } finally {
    await lock.end();
  }
});

test('production requests are refused while migrations are pending', async () => {
  await previousSchema();
  const app = createApp({
    env: { MONVRA_ENV: 'production' },
    persistence: createPostgresPersistence(pool),
    database: pool,
    requireCurrentMigrations: true,
  });
  expect((await app.request('/health')).status).toBe(200);
  expect((await app.request('/api/access-policy')).status).toBe(503);
  await upgradeDatabase(env());
  expect((await app.request('/api/access-policy')).status).toBe(200);
});

test('production startup does not migrate a pending database', async () => {
  await previousSchema();
  // The production URL validator requires a strong database password.
  // Use a separate role only for this isolated database.
  const role = `monvra_start_${randomUUID().replaceAll('-', '')}`;
  const password = randomBytes(24).toString('hex');
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
  let child: ReturnType<typeof spawn> | undefined;
  try {
    await admin.query(`GRANT ALL ON DATABASE ${databaseName} TO ${role}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await pool.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`,
    );
    const productionUrl = new URL(url);
    productionUrl.username = role;
    productionUrl.password = password;
    const port = 18000 + Math.floor(Math.random() * 1000);
    child = spawn(process.execPath, ['--import', 'tsx', 'src/node.ts'], {
      cwd: new URL('..', import.meta.url),
      env: {
        ...env(),
        MONVRA_ENV: 'production',
        DATABASE_URL: productionUrl.toString(),
        MONVRA_PRIVATE_DATABASE: 'true',
        BETTER_AUTH_SECRET: 'q7Vb2nR9xL4mK8sD3fH6jP1zC5wY0tUa',
        BETTER_AUTH_URL: 'https://money.example.com',
        MONVRA_OWNER_EMAIL: 'owner@example.com',
        PORT: String(port),
        MONVRA_FILES_DIR: directory,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let response: Response | undefined;
    for (let i = 0; i < 100; i++) {
      try {
        response = await fetch(`http://127.0.0.1:${port}/api/access-policy`);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    expect(response?.status).toBe(503);
    expect(await pendingPostgresMigrations(pool)).toEqual([
      POSTGRES_MIGRATIONS.at(-1)!.id,
    ]);
  } finally {
    if (child && child.exitCode === null) {
      const exited = new Promise((resolve) => child!.once('exit', resolve));
      child.kill('SIGTERM');
      await exited;
    }
    await pool.query(`DROP OWNED BY ${role}`);
    await admin.query(`DROP ROLE ${role}`);
  }
}, 20000);
