import { expect, test } from 'vitest';
import { POSTGRES_MIGRATIONS } from './migrate.js';
import { createPostgresPersistence, migratePostgres } from './postgres.js';

test('reports persistence up when Postgres answers', async () => {
  const persistence = createPostgresPersistence({
    query: async () => [{ '?column?': 1 }],
  });

  expect(await persistence.health()).toBe('up');
});

test('reports persistence down when Postgres fails', async () => {
  const persistence = createPostgresPersistence({
    query: async () => {
      throw new Error('connect failed');
    },
  });

  expect(await persistence.health()).toBe('down');
});

test('serializes postgres migrations with an advisory lock', async () => {
  const statements: string[] = [];

  await migratePostgres({
    query: async (sql) => {
      statements.push(sql);
      if (sql.includes('schema_migrations') && sql.includes('SELECT id')) {
        return {
          rows: POSTGRES_MIGRATIONS.map((migration) => ({ id: migration.id })),
        };
      }
      return { rows: [] };
    },
  });

  expect(statements[0]).toMatch(/pg_advisory_lock/);
  expect(statements.at(-1)).toMatch(/pg_advisory_unlock/);
});
