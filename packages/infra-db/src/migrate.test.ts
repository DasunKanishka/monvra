import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import type Pg from '../../../apps/api/node_modules/@types/pg/index.js';

const pg = createRequire(
  new URL('../../../apps/api/package.json', import.meta.url),
)('pg') as typeof Pg;
import {
  createPostgresMigrationClient,
  migratePostgres,
  pendingPostgresMigrations,
} from './postgres.js';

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

function sqlBeforeLedger(
  migrations: Array<{ id: string; sql: string }>,
): string {
  return migrations
    .filter(
      (migration) =>
        migration.id !== '0005_ledger' &&
        migration.id !== '0006_ledger_delete' &&
        migration.id !== '0007_import_export' &&
        migration.id !== '0008_budgeting' &&
        migration.id !== '0009_planning' &&
        migration.id !== '0010_investments' &&
        migration.id !== '0011_business' &&
        migration.id !== '0012_intelligence' &&
        migration.id !== '0013_household' &&
        migration.id !== '0014_developer_platform' &&
        migration.id !== '0015_spreadsheet_import' &&
        migration.id !== '0016_third_party_migration' &&
        migration.id !== '0017_recurrence_detect' &&
        migration.id !== '0018_loan_payoff' &&
        migration.id !== '0019_long_term_planning' &&
        migration.id !== '0020_backup_status' &&
        migration.id !== '0021_temporary_files' &&
        migration.id !== '0022_rate_limits' &&
        migration.id !== '0023_account_deletion',
    )
    .map((migration) => migration.sql)
    .join('\n');
}

test('identity migrations create auth tables and no ledger tables', () => {
  const postgresSql = sqlBeforeLedger(POSTGRES_MIGRATIONS);
  const d1Sql = sqlBeforeLedger(D1_MIGRATIONS);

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

test('FX migrations create catalogue, rates, and snapshots with no ledger tables', () => {
  const postgresSql = sqlBeforeLedger(POSTGRES_MIGRATIONS);
  const d1Sql = sqlBeforeLedger(D1_MIGRATIONS);

  for (const sql of [postgresSql, d1Sql]) {
    expect(sql).toMatch(/create table if not exists "currency"/i);
    expect(sql).toMatch(/create table if not exists "fx_rate"/i);
    expect(sql).toMatch(/create table if not exists "fx_conversion_snapshot"/i);
    expect(sql).toContain("'LKR'");
    expect(sql).toContain("'JPY'");
    expect(sql).toContain("'KWD'");
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).not.toMatch(/journal|posting|ledger_account/i);
    expect(sql).not.toMatch(/insert into "fx_rate"/i);
  }
});

test('ledger migrations create owner-scoped books and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0005_ledger',
  );
  const d1 = D1_MIGRATIONS.find((migration) => migration.id === '0005_ledger');

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "ledger_account"/i);
    expect(sql).toMatch(/create table if not exists "financial_account"/i);
    expect(sql).toMatch(/create table if not exists "category"/i);
    expect(sql).toMatch(/create table if not exists "journal_entry"/i);
    expect(sql).toMatch(/create table if not exists "posting"/i);
    expect(sql).toMatch(/create table if not exists "ledger_transaction"/i);
    expect(sql).toMatch(/create table if not exists "reconciliation_session"/i);
    expect(sql).toMatch(/create table if not exists "audit_event"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).toMatch(/amountMinor.*> 0/i);
    expect(sql).toMatch(/"currency"/);
    expect(sql).not.toMatch(/insert into "ledger_account"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
    expect(sql).not.toMatch(/insert into "journal_entry"/i);
    expect(sql).not.toMatch(/insert into "ledger_transaction"/i);
  }
});

test('ledger delete migration cascades remaining owner foreign keys', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0006_ledger_delete',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0006_ledger_delete',
  );

  expect(postgres?.sql).toMatch(/ON DELETE CASCADE/i);
  expect(d1?.sql).toMatch(/ON DELETE CASCADE/i);
  expect(postgres?.sql).not.toMatch(/insert into "financial_account"/i);
  expect(d1?.sql).not.toMatch(/insert into "financial_account"/i);
});

test('import-export migrations create owner-scoped batches and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0007_import_export',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0007_import_export',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "import_batch"/i);
    expect(sql).toMatch(/create table if not exists "import_line"/i);
    expect(sql).toMatch(/create table if not exists "import_mapping"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).toMatch(/importFingerprint/i);
    expect(sql).toMatch(/unique/i);
    expect(sql).not.toMatch(/insert into "import_batch"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
  }
});

test('budgeting migrations create owner-scoped tables and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0008_budgeting',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0008_budgeting',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "budget_period"/i);
    expect(sql).toMatch(/create table if not exists "envelope"/i);
    expect(sql).toMatch(/create table if not exists "budget_allocation"/i);
    expect(sql).toMatch(/create table if not exists "envelope_transfer"/i);
    expect(sql).toMatch(/create table if not exists "tag"/i);
    expect(sql).toMatch(/create table if not exists "transaction_tag"/i);
    expect(sql).toMatch(/create table if not exists "watchlist"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).toMatch(/allocatedMinor/i);
    expect(sql).not.toMatch(/insert into "envelope"/i);
    expect(sql).not.toMatch(/insert into "budget_period"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
  }
});

test('planning migrations create owner-scoped tables and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0009_planning',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0009_planning',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "recurring_bill"/i);
    expect(sql).toMatch(/create table if not exists "bill_occurrence"/i);
    expect(sql).toMatch(/create table if not exists "savings_goal"/i);
    expect(sql).toMatch(/create table if not exists "goal_contribution"/i);
    expect(sql).toMatch(/create table if not exists "loan"/i);
    expect(sql).toMatch(/create table if not exists "loan_payment"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).toMatch(/expectedAmountMinor/i);
    expect(sql).toMatch(/remainingPrincipalMinor/i);
    expect(sql).not.toMatch(/insert into "recurring_bill"/i);
    expect(sql).not.toMatch(/insert into "savings_goal"/i);
    expect(sql).not.toMatch(/insert into "loan"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
  }
});

test('investments migrations create owner-scoped tables and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0010_investments',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0010_investments',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "investment_portfolio"/i);
    expect(sql).toMatch(/create table if not exists "security"/i);
    expect(sql).toMatch(/create table if not exists "security_price"/i);
    expect(sql).toMatch(/create table if not exists "investment_transaction"/i);
    expect(sql).toMatch(/create table if not exists "holding_lot"/i);
    expect(sql).toMatch(/create table if not exists "benchmark_series"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).toMatch(/quantityScale/i);
    expect(sql).not.toMatch(/insert into "investment_portfolio"/i);
    expect(sql).not.toMatch(/insert into "security"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
  }
});

test('business migrations create owner-scoped tables and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0011_business',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0011_business',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "business_profile"/i);
    expect(sql).toMatch(/create table if not exists "business_account_link"/i);
    expect(sql).toMatch(/create table if not exists "business_client"/i);
    expect(sql).toMatch(/create table if not exists "business_invoice"/i);
    expect(sql).toMatch(/create table if not exists "business_invoice_line"/i);
    expect(sql).toMatch(/create table if not exists "mileage_record"/i);
    expect(sql).toMatch(/create table if not exists "tax_rate_table"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).toMatch(/distanceMetres/i);
    expect(sql).not.toMatch(/insert into "business_profile"/i);
    expect(sql).not.toMatch(/insert into "business_client"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
  }
});

test('intelligence migrations create owner-scoped tables and no sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0012_intelligence',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0012_intelligence',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "merchant"/i);
    expect(sql).toMatch(/create table if not exists "merchant_alias"/i);
    expect(sql).toMatch(/create table if not exists "categorisation_rule"/i);
    expect(sql).toMatch(/create table if not exists "health_score_snapshot"/i);
    expect(sql).toMatch(/ON DELETE CASCADE/i);
    expect(sql).not.toMatch(/insert into "merchant"/i);
    expect(sql).not.toMatch(/insert into "categorisation_rule"/i);
  }

  const beforePostgres = POSTGRES_MIGRATIONS.filter(
    (migration) => migration.id !== '0012_intelligence',
  )
    .map((migration) => migration.sql)
    .join('\n');
  expect(beforePostgres).not.toMatch(/create table if not exists "merchant"/i);
});

test('household migrations create workspace tables and backfill without sample inserts', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0013_household',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0013_household',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "workspace"/i);
    expect(sql).toMatch(/create table if not exists "workspace_membership"/i);
    expect(sql).toMatch(/create table if not exists "workspace_invitation"/i);
    expect(sql).toMatch(/create table if not exists "transaction_comment"/i);
    expect(sql).toMatch(/"workspaceId"/i);
    expect(sql).toMatch(/personal/i);
    expect(sql).not.toMatch(/insert into "workspace_invitation"/i);
    expect(sql).not.toMatch(/insert into "transaction_comment"/i);
    expect(sql).not.toMatch(/insert into "financial_account"/i);
  }

  const beforePostgres = POSTGRES_MIGRATIONS.filter(
    (migration) => migration.id !== '0013_household',
  )
    .map((migration) => migration.sql)
    .join('\n');
  expect(beforePostgres).not.toMatch(/create table if not exists "workspace"/i);
});

test('developer-platform migrations create hashed keys and webhook logs with no samples', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0014_developer_platform',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0014_developer_platform',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "api_key"/i);
    expect(sql).toMatch(/create table if not exists "webhook_endpoint"/i);
    expect(sql).toMatch(/create table if not exists "webhook_event"/i);
    expect(sql).toMatch(/"keyHash"/i);
    expect(sql).toMatch(/"prefix"/i);
    expect(sql).not.toMatch(/"plaintext"/i);
    expect(sql).not.toMatch(/insert into "api_key"/i);
    expect(sql).not.toMatch(/insert into "webhook_endpoint"/i);
    expect(sql).not.toMatch(/insert into "webhook_event"/i);
  }
});

test('spreadsheet-import migrations allow xls and xlsx parsers with no sample batches', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0015_spreadsheet_import',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0015_spreadsheet_import',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toContain("'xls'");
    expect(sql).toContain("'xlsx'");
    expect(sql).not.toMatch(/insert into "import_batch"/i);
  }
});

test('third-party-migration migrations store preview status with no sample batches', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0016_third_party_migration',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0016_third_party_migration',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "migration_batch"/i);
    expect(sql).toMatch(/create table if not exists "migration_report_item"/i);
    expect(sql).toMatch(/"source"/i);
    expect(sql).toMatch(/"fileHash"/i);
    expect(sql).toMatch(/preview/);
    expect(sql).toMatch(/committed/);
    expect(sql).toMatch(/discarded/);
    expect(sql).toMatch(/actual/);
    expect(sql).toMatch(/firefly/);
    expect(sql).not.toMatch(/insert into "migration_batch"/i);
    expect(sql).not.toMatch(/insert into "migration_report_item"/i);
  }
});

test('recurrence-detect migrations store dismissals with no sample rows', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0017_recurrence_detect',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0017_recurrence_detect',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "recurrence_dismissal"/i);
    expect(sql).toMatch(/"groupKey"/i);
    expect(sql).toMatch(/"amountMinor"/i);
    expect(sql).toMatch(/"evidenceIds"/i);
    expect(sql).toMatch(/weekly/);
    expect(sql).toMatch(/monthly/);
    expect(sql).toMatch(/yearly/);
    expect(sql).not.toMatch(/insert into "recurrence_dismissal"/i);
  }
});

test('loan-payoff migrations store card terms with no sample rows', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0018_loan_payoff',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0018_loan_payoff',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "card_payoff_term"/i);
    expect(sql).toMatch(/"financialAccountId"/i);
    expect(sql).toMatch(/"rateNumerator"/i);
    expect(sql).toMatch(/"minimumPaymentMinor"/i);
    expect(sql).toMatch(/"nextDueOn"/i);
    expect(sql).not.toMatch(/insert into "card_payoff_term"/i);
  }
});

test('long-term-planning migrations store scenarios with no sample rows', () => {
  const postgres = POSTGRES_MIGRATIONS.find(
    (migration) => migration.id === '0019_long_term_planning',
  );
  const d1 = D1_MIGRATIONS.find(
    (migration) => migration.id === '0019_long_term_planning',
  );

  expect(postgres).toBeDefined();
  expect(d1).toBeDefined();

  for (const sql of [postgres!.sql, d1!.sql]) {
    expect(sql).toMatch(/create table if not exists "long_term_scenario"/i);
    expect(sql).toMatch(/"returnBps"/i);
    expect(sql).toMatch(/"seed"/i);
    expect(sql).not.toMatch(/insert into "long_term_scenario"/i);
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
    '0004_fx',
    '0005_ledger',
    '0006_ledger_delete',
    '0007_import_export',
    '0008_budgeting',
    '0009_planning',
    '0010_investments',
    '0011_business',
    '0012_intelligence',
    '0013_household',
    '0014_developer_platform',
    '0015_spreadsheet_import',
    '0016_third_party_migration',
    '0017_recurrence_detect',
    '0018_loan_payoff',
    '0019_long_term_planning',
    '0020_backup_status',
    '0021_temporary_files',
    '0022_rate_limits',
    '0023_account_deletion',
  ]);
  expect(statements[0]).toContain('schema_migrations');
  expect(statements[1]).toContain('primaryCurrency');
  expect(statements[2]).toContain('twoFactorVerified');
  expect(statements[3]).toContain('fx_rate');
  expect(statements[4]).toContain('ledger_account');
  expect(statements[5]).toContain('posting_ledgerAccountId_fkey');
  expect(statements[6]).toContain('import_batch');
  expect(statements[7]).toContain('budget_period');
  expect(statements[8]).toContain('recurring_bill');
  expect(statements[9]).toContain('investment_portfolio');
  expect(statements[10]).toContain('business_profile');
  expect(statements[11]).toContain('merchant');
  expect(statements[12]).toContain('workspace_membership');
  expect(statements[13]).toContain('api_key');
  expect(statements[14]).toContain("'xlsx'");
  expect(statements[15]).toContain('migration_batch');
  expect(statements[16]).toContain('recurrence_dismissal');
  expect(statements[17]).toContain('card_payoff_term');
  expect(statements[18]).toContain('long_term_scenario');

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
    '0004_fx',
    '0005_ledger',
    '0006_ledger_delete',
    '0007_import_export',
    '0008_budgeting',
    '0009_planning',
    '0010_investments',
    '0011_business',
    '0012_intelligence',
    '0013_household',
    '0014_developer_platform',
    '0015_spreadsheet_import',
    '0016_third_party_migration',
    '0017_recurrence_detect',
    '0018_loan_payoff',
    '0019_long_term_planning',
    '0020_backup_status',
    '0021_temporary_files',
    '0022_rate_limits',
    '0023_account_deletion',
  ]);
  expect(statements).toHaveLength(1);
  expect(statements[0]).toContain('schema_migrations');
});

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_migrations_${randomUUID().replaceAll('-', '')}`;
let pool: InstanceType<typeof pg.Pool>;

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
});

beforeEach(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
});

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
});

test('holds the migration lock on one connection and migrates concurrently once', async () => {
  const connections = new Map<string, number[]>();
  const tracking = {
    totalCount: 0,
    query: (sql: string, params?: unknown[]) => pool.query(sql, params),
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (sql: string, params?: unknown[]) => {
          const result = await client.query(sql, params);
          if (sql.includes('pg_advisory')) {
            const pid = (
              await client.query<{ pid: number }>(
                'SELECT pg_backend_pid() AS pid',
              )
            ).rows[0]!.pid;
            const key = sql.includes('unlock') ? 'unlock' : 'lock';
            connections.set(key, [...(connections.get(key) ?? []), pid]);
          }
          return result;
        },
        release: (error?: Error | boolean) => client.release(error),
      };
    },
  };
  await Promise.all([
    migratePostgres(tracking),
    migratePostgres(pool),
    migratePostgres(pool),
  ]);
  expect(connections.get('lock')).toHaveLength(1);
  expect(connections.get('unlock')).toEqual(connections.get('lock'));
  const applied = await pool.query<{ id: string }>(
    'SELECT id FROM schema_migrations ORDER BY id',
  );
  expect(applied.rows.map((row) => row.id)).toEqual(
    POSTGRES_MIGRATIONS.map((migration) => migration.id),
  );
  expect(await pendingPostgresMigrations(pool)).toEqual([]);
});

test('rolls back a migration when its SQL or migration record fails', async () => {
  await migratePostgres(pool);
  const client = createPostgresMigrationClient(pool);
  await expect(
    applyMigrations(client, [
      ...POSTGRES_MIGRATIONS,
      {
        id: 'test_sql_failure',
        sql: 'CREATE TABLE failed_sql (id int); SELECT * FROM missing_table;',
      },
    ]),
  ).rejects.toThrow();

  await pool.query(`
    CREATE FUNCTION reject_migration_record() RETURNS trigger AS $$
    BEGIN
      IF NEW.id = 'test_record_failure' THEN
        RAISE EXCEPTION 'record rejected';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER reject_migration_record BEFORE INSERT ON schema_migrations
    FOR EACH ROW EXECUTE FUNCTION reject_migration_record();
  `);
  await expect(
    applyMigrations(client, [
      ...POSTGRES_MIGRATIONS,
      {
        id: 'test_record_failure',
        sql: 'CREATE TABLE failed_record (id int);',
      },
    ]),
  ).rejects.toThrow('record rejected');

  const tables = await pool.query(
    "SELECT to_regclass('failed_sql') AS sql, to_regclass('failed_record') AS record",
  );
  expect(tables.rows[0]).toEqual({ sql: null, record: null });
  expect(await pendingPostgresMigrations(pool)).toEqual([]);
});

test('reports pending migrations without changing the database and upgrades previous data', async () => {
  expect(await pendingPostgresMigrations(pool)).toEqual(
    POSTGRES_MIGRATIONS.map((migration) => migration.id),
  );
  expect(
    (await pool.query("SELECT to_regclass('schema_migrations') AS name")).rows,
  ).toEqual([{ name: null }]);

  const previous = POSTGRES_MIGRATIONS.slice(0, -1);
  const client = await pool.connect();
  try {
    for (const migration of previous) {
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [
        migration.id,
      ]);
    }
  } finally {
    client.release();
  }
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified")
     VALUES ('synthetic', 'Synthetic', 'synthetic@example.com', false)`,
  );
  const before = (await pool.query('SELECT * FROM "user"')).rows;
  expect(await pendingPostgresMigrations(pool)).toEqual([
    POSTGRES_MIGRATIONS.at(-1)!.id,
  ]);
  await migratePostgres(pool);
  expect((await pool.query('SELECT * FROM "user"')).rows).toEqual(before);
  expect(await pendingPostgresMigrations(pool)).toEqual([]);
});
