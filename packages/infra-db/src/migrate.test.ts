import { expect, test } from 'vitest';
import {
  applyMigrations,
  D1_MIGRATIONS,
  FOUNDATION_MIGRATIONS,
  POSTGRES_MIGRATIONS,
} from './migrate.js';

test('foundation migrations create no ledger tables', () => {
  const sql = FOUNDATION_MIGRATIONS.map((migration) => migration.sql).join(
    '\n',
  );

  expect(sql).toContain('schema_migrations');
  expect(sql).not.toMatch(/journal|posting|ledger_account|transaction/i);
});

test('identity migrations create auth tables and no ledger tables', () => {
  const postgresSql = POSTGRES_MIGRATIONS.map(
    (migration) => migration.sql,
  ).join('\n');
  const d1Sql = D1_MIGRATIONS.map((migration) => migration.sql).join('\n');

  for (const sql of [postgresSql, d1Sql]) {
    expect(sql).toContain('schema_migrations');
    expect(sql).toMatch(/create table if not exists "user"/i);
    expect(sql).toMatch(/create table if not exists "session"/i);
    expect(sql).toMatch(/create table if not exists "account"/i);
    expect(sql).toMatch(/create table if not exists "verification"/i);
    expect(sql).toMatch(/create table if not exists "twoFactor"/i);
    expect(sql).toMatch(/create table if not exists "passkey"/i);
    expect(sql).toMatch(/create table if not exists "rateLimit"/i);
    expect(sql).toContain('locale');
    expect(sql).toContain('timeZone');
    expect(sql).toContain('primaryCurrency');
    expect(sql).toContain('twoFactorVerified');
    expect(sql).not.toMatch(/journal|posting|ledger_account/i);
  }
});

test('applies pending migrations once', async () => {
  const applied: string[] = [];
  const statements: string[] = [];

  await applyMigrations(
    {
      appliedIds: async () => applied,
      exec: async (sql) => {
        statements.push(sql);
      },
      record: async (id) => {
        applied.push(id);
      },
    },
    POSTGRES_MIGRATIONS,
  );

  expect(applied).toEqual([
    '0001_foundation',
    '0002_identity',
    '0003_session_two_factor',
  ]);
  expect(statements[0]).toContain('schema_migrations');
  expect(statements[1]).toContain('primaryCurrency');
  expect(statements[2]).toContain('twoFactorVerified');

  statements.length = 0;
  await applyMigrations(
    {
      appliedIds: async () => applied,
      exec: async (sql) => {
        statements.push(sql);
      },
      record: async (id) => {
        applied.push(id);
      },
    },
    POSTGRES_MIGRATIONS,
  );

  expect(applied).toEqual([
    '0001_foundation',
    '0002_identity',
    '0003_session_two_factor',
  ]);
  expect(statements).toHaveLength(1);
  expect(statements[0]).toContain('schema_migrations');
});
