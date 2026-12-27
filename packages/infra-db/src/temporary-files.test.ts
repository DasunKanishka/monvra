import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type Pg from '../../../apps/api/node_modules/@types/pg/index.js';
import { migratePostgres } from './postgres.js';
import {
  createPostgresFileStore,
  expirePendingFiles,
} from './temporary-files.js';

const pg = createRequire(
  new URL('../../../apps/api/package.json', import.meta.url),
)('pg') as typeof Pg;
const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const name = `monvra_temporary_${randomUUID().replaceAll('-', '')}`;
let pool: Pg.Pool;

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  pool = new pg.Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
});

beforeEach(async () => {
  await pool.query('DELETE FROM "user"');
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified")
     VALUES ('u', 'Synthetic', 'temporary@example.com', false)`,
  );
  await pool.query(
    `INSERT INTO workspace (id, kind, name, "ownerUserId")
     VALUES ('personal-u', 'personal', 'Personal', 'u') ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO ledger_account (id, "userId", name, type, currency)
     VALUES ('ledger', 'u', 'Cash', 'asset', 'LKR')`,
  );
  await pool.query(
    `INSERT INTO financial_account (id, "userId", "workspaceId", name, kind, currency, "ledgerAccountId")
     VALUES ('cash', 'u', 'personal-u', 'Cash', 'cash', 'LKR', 'ledger')`,
  );
});

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
});

async function preview(id: string, kind: 'imports' | 'migrations' = 'imports') {
  if (kind === 'imports') {
    await pool.query(
      `INSERT INTO import_batch (id, "userId", "workspaceId", "financialAccountId", "fileHash", parser, status)
       VALUES ($1, 'u', 'personal-u', 'cash', 'hash', 'csv', 'preview')`,
      [id],
    );
  } else {
    await pool.query(
      `INSERT INTO migration_batch (id, "userId", "workspaceId", source, "fileHash", status)
       VALUES ($1, 'u', 'personal-u', 'firefly', 'hash', 'preview')`,
      [id],
    );
  }
  return `${kind}/personal-u/${id}`;
}

test('persists pending files across store instances and removes them when batches finish', async () => {
  const store = createPostgresFileStore(pool);
  const contents = 'Date,Amount\n2026-12-23,-25.00\nරු\u0000';
  for (const [kind, table] of [
    ['imports', 'import_batch'],
    ['migrations', 'migration_batch'],
  ] as const) {
    for (const status of ['committed', 'discarded']) {
      const id = `${kind}-${status}`;
      const key = await preview(id, kind);
      await store.put(key, contents);
      expect(await createPostgresFileStore(pool).get(key)).toBe(contents);
      await pool.query(`UPDATE ${table} SET status = $1 WHERE id = $2`, [
        status,
        id,
      ]);
      await expect(store.get(key)).rejects.toThrow('File not found');
      await expect(store.put(key, contents)).rejects.toThrow();
    }
  }
  expect((await pool.query('SELECT key FROM temporary_files')).rows).toEqual(
    [],
  );
});

test('expires abandoned previews after seven days and keeps newer files', async () => {
  const store = createPostgresFileStore(pool);
  const oldImport = await preview('old');
  const oldMigration = await preview('old-migration', 'migrations');
  const recent = await preview('recent');
  for (const key of [oldImport, oldMigration, recent]) {
    await store.put(key, 'synthetic');
  }
  await pool.query(
    `UPDATE import_batch SET "createdAt" = CURRENT_TIMESTAMP - interval '8 days' WHERE id = 'old'`,
  );
  await pool.query(
    `UPDATE migration_batch SET "createdAt" = CURRENT_TIMESTAMP - interval '8 days' WHERE id = 'old-migration'`,
  );
  await pool.query(
    `UPDATE import_batch SET "createdAt" = CURRENT_TIMESTAMP - interval '6 days' WHERE id = 'recent'`,
  );
  await expect(store.get(oldImport)).rejects.toThrow('File not found');
  await expirePendingFiles(pool);
  expect(
    (await pool.query('SELECT id, status FROM import_batch ORDER BY id')).rows,
  ).toEqual([
    { id: 'old', status: 'expired' },
    { id: 'recent', status: 'preview' },
  ]);
  expect((await pool.query('SELECT status FROM migration_batch')).rows).toEqual(
    [{ status: 'expired' }],
  );
  expect((await pool.query('SELECT key FROM temporary_files')).rows).toEqual([
    { key: recent },
  ]);
});

test('deletes temporary files with the owning account', async () => {
  const store = createPostgresFileStore(pool);
  await store.put(await preview('one'), 'synthetic');
  await store.put(await preview('two', 'migrations'), 'synthetic');
  await pool.query('DELETE FROM "user" WHERE id = $1', ['u']);
  expect((await pool.query('SELECT key FROM temporary_files')).rows).toEqual(
    [],
  );
});
