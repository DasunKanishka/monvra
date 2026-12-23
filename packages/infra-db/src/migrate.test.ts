import { expect, test } from 'vitest';
import { applyMigrations, FOUNDATION_MIGRATIONS } from './migrate.js';

test('foundation migrations create no ledger tables', () => {
  const sql = FOUNDATION_MIGRATIONS.map((migration) => migration.sql).join(
    '\n',
  );

  expect(sql).toContain('schema_migrations');
  expect(sql).not.toMatch(/journal|posting|ledger_account|transaction/i);
});

test('applies pending migrations once', async () => {
  const applied: string[] = [];
  const statements: string[] = [];

  await applyMigrations({
    appliedIds: async () => applied,
    exec: async (sql) => {
      statements.push(sql);
    },
    record: async (id) => {
      applied.push(id);
    },
  });

  expect(applied).toEqual(['0001_foundation']);
  expect(statements[0]).toContain('schema_migrations');

  statements.length = 0;
  await applyMigrations({
    appliedIds: async () => applied,
    exec: async (sql) => {
      statements.push(sql);
    },
    record: async (id) => {
      applied.push(id);
    },
  });

  expect(applied).toEqual(['0001_foundation']);
  expect(statements).toHaveLength(1);
  expect(statements[0]).toContain('schema_migrations');
});
