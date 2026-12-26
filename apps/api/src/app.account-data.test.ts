import { randomUUID } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

// Every table must be reviewed when the schema changes.
const reviewedTables: Record<string, string> = {
  account: 'Authentication credentials are excluded.',
  api_key: 'exported',
  audit_event: 'exported',
  backup_status: 'Service-wide backup status.',
  benchmark_point: 'exported',
  benchmark_series: 'exported',
  bill_occurrence: 'exported',
  budget_allocation: 'exported',
  budget_period: 'exported',
  business_account_link: 'exported',
  business_client: 'exported',
  business_invoice: 'exported',
  business_invoice_line: 'exported',
  business_profile: 'exported',
  card_payoff_term: 'exported',
  categorisation_rule: 'exported',
  categorisation_rule_action: 'exported',
  categorisation_rule_condition: 'exported',
  category: 'exported',
  category_correction: 'exported',
  currency: 'Shared currency catalogue.',
  envelope: 'exported',
  envelope_transfer: 'exported',
  financial_account: 'exported',
  fx_conversion_snapshot: 'exported',
  fx_rate: 'exported',
  goal_contribution: 'exported',
  health_score_snapshot: 'exported',
  holding_lot: 'exported',
  import_batch: 'exported',
  import_line: 'exported',
  import_mapping: 'exported',
  investment_portfolio: 'exported',
  investment_transaction: 'exported',
  journal_entry: 'exported',
  ledger_account: 'exported',
  ledger_transaction: 'exported',
  ledger_transaction_split: 'exported',
  loan: 'exported',
  loan_payment: 'exported',
  long_term_scenario: 'exported',
  merchant: 'exported',
  merchant_alias: 'exported',
  migration_batch: 'exported',
  migration_report_item: 'exported',
  mileage_record: 'exported',
  operation_rate_limit: 'exported',
  passkey: 'exported',
  posting: 'exported',
  rateLimit: 'Short-lived authentication rate limits keyed by client address.',
  reconciliation_session: 'exported',
  recurrence_dismissal: 'exported',
  recurring_bill: 'exported',
  savings_goal: 'exported',
  schema_migrations: 'Database migration history.',
  security: 'exported',
  security_price: 'exported',
  session: 'exported',
  tag: 'exported',
  tax_rate_band: 'exported',
  tax_rate_table: 'exported',
  temporary_files:
    'Raw uploaded statement files are excluded; metadata is exported.',
  transaction_comment: 'exported',
  transaction_merchant: 'exported',
  transaction_tag: 'exported',
  twoFactor: 'Authenticator secrets and backup codes are excluded.',
  user: 'exported',
  verification: 'Authentication verification secrets are excluded.',
  watchlist: 'exported',
  webhook_endpoint: 'exported',
  webhook_event: 'exported',
  workspace: 'exported',
  workspace_invitation: 'exported',
  workspace_membership: 'exported',
};

const admin = new pg.Client({
  connectionString:
    process.env.DATABASE_URL ??
    'postgres://monvra:monvra@127.0.0.1:5432/monvra',
});
const databaseName = `monvra_account_data_${randomUUID().replaceAll('-', '')}`;
const origin = 'http://127.0.0.1:5173';
const password = 'correct-horse-battery';
let pool: pg.Pool;
let app: ReturnType<typeof createApp>;
const users: Array<{ id: string; email: string; cookie: string }> = [];

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const url = new URL(
    process.env.DATABASE_URL ??
      'postgres://monvra:monvra@127.0.0.1:5432/monvra',
  );
  url.pathname = `/${databaseName}`;
  pool = new pg.Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
  app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    database: pool,
    auth: createAuth({
      database: pool,
      secret: 'test-only-better-auth-secret-value',
      baseURL: 'http://127.0.0.1:8787',
      rateLimit: false,
    }),
  });
  for (const name of ['first', 'second']) {
    const email = `${name}@example.com`;
    const response = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { id: string } };
    await pool.query(
      'UPDATE "user" SET "twoFactorEnabled" = true WHERE id = $1',
      [body.user.id],
    );
    await pool.query(
      'UPDATE "session" SET "twoFactorVerified" = true WHERE "userId" = $1',
      [body.user.id],
    );
    users.push({
      id: body.user.id,
      email,
      cookie: response.headers
        .getSetCookie()
        .map((value) => value.split(';', 1)[0])
        .join('; '),
    });
  }
}, 30000);

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
});

async function request(index: number, path: string, body?: unknown) {
  return app.request(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      origin,
      cookie: users[index]!.cookie,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('every database table is covered by the account data review', async () => {
  const tables = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  );
  expect(tables.rows.map((row) => row.tablename)).toEqual(
    Object.keys(reviewedTables).sort(),
  );
});

test('exports personal records and deletes them while preserving another user', async () => {
  for (const [index, user] of users.entries()) {
    const initial = await request(index, '/api/account/export');
    expect(initial.status).toBe(200);
    const workspace = `personal-${user.id}`;
    await pool.query(
      `INSERT INTO import_mapping
       (id, "userId", "workspaceId", name, "dateColumn", "amountColumn", "descriptionColumn")
       VALUES ($1, $2, $3, $4, 'Date', 'Amount', 'Description')`,
      [`mapping-${index}`, user.id, workspace, `Mapping ${index}`],
    );
    await pool.query(
      `INSERT INTO webhook_endpoint (id, "ownerUserId", url, "signingSecret", "eventTypes")
       VALUES ($1, $2, 'https://hooks.example.com/hook', 'synthetic-signing-secret', '["transaction.posted"]')`,
      [`webhook-${index}`, user.id],
    );
    await pool.query(
      `INSERT INTO webhook_event (id, "endpointId", "eventType", payload, "attemptCount", "lastStatus")
       VALUES ($1, $2, 'transaction.posted', '{}', 1, 200)`,
      [`event-${index}`, `webhook-${index}`],
    );
    await pool.query(
      `INSERT INTO migration_batch (id, "userId", "workspaceId", source, "fileHash", status)
       VALUES ($1, $2, $3, 'firefly', 'synthetic-hash', 'preview')`,
      [`migration-${index}`, user.id, workspace],
    );
    await pool.query(
      `INSERT INTO temporary_files (key, "userId", "workspaceId", "migrationBatchId", contents)
       VALUES ($1, $2, $3, $4, convert_to('synthetic raw statement', 'UTF8'))`,
      [
        `migrations/${workspace}/migration-${index}`,
        user.id,
        workspace,
        `migration-${index}`,
      ],
    );
    await pool.query(
      `INSERT INTO verification (id, identifier, value, "expiresAt")
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP + interval '10 minutes'),
              ($4, $5, '0', CURRENT_TIMESTAMP + interval '10 minutes')`,
      [
        `verification-${index}`,
        `2fa-synthetic-${index}`,
        user.id,
        `attempts-${index}`,
        `2fa-attempts-2fa-synthetic-${index}`,
      ],
    );
  }

  const first = users[0]!;
  const second = users[1]!;
  const created = await request(1, '/api/households', { name: 'Shared books' });
  expect(created.status).toBe(200);
  const household = (await created.json()) as { id: string };
  await pool.query(
    `INSERT INTO workspace_invitation
     (id, "workspaceId", "inviteeEmail", role, "tokenHash", "expiresAt", "invitedByUserId")
     VALUES ('invitation-first', $1, $2, 'editor', 'synthetic-invitation-hash',
             CURRENT_TIMESTAMP + interval '1 day', $3)`,
    [household.id, first.email, second.id],
  );
  await pool.query(
    `INSERT INTO backup_status (id, "lastAttemptAt", "lastOutcome")
     VALUES (1, CURRENT_TIMESTAMP, 'success')`,
  );

  const response = await request(0, '/api/account/export');
  expect(response.status).toBe(200);
  const exported = (await response.json()) as Record<string, unknown>;
  expect(exported.importMappings).toEqual([
    expect.objectContaining({ id: 'mapping-0', name: 'Mapping 0' }),
  ]);
  expect(exported.webhookEvents).toEqual([
    expect.objectContaining({
      id: 'event-0',
      endpointId: 'webhook-0',
      lastStatus: 200,
    }),
  ]);
  expect(exported.workspaceInvitations).toEqual([
    expect.objectContaining({
      id: 'invitation-first',
      inviteeEmail: first.email,
    }),
  ]);
  expect(exported.pendingFiles).toEqual([
    expect.objectContaining({ migrationBatchId: 'migration-0' }),
  ]);
  expect(exported.operationRateLimit).toEqual([
    expect.objectContaining({ count: expect.any(Number) }),
  ]);
  const serialized = JSON.stringify(exported);
  for (const secret of [
    'synthetic-signing-secret',
    'synthetic-invitation-hash',
    'synthetic raw statement',
    'mapping-1',
    'event-1',
    'migration-1',
  ]) {
    expect(serialized).not.toContain(secret);
  }

  const wrong = await request(0, '/api/account/delete', {
    password: 'incorrect-password',
  });
  expect(wrong.status).toBe(400);
  expect(
    (await pool.query('SELECT id FROM "user" WHERE id = $1', [first.id]))
      .rowCount,
  ).toBe(1);

  const deleted = await request(0, '/api/account/delete', { password });
  expect(deleted.status).toBe(200);

  const tables = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  for (const { tablename } of tables.rows) {
    const remaining = await pool.query(
      `SELECT to_jsonb(t) AS row FROM "${tablename.replaceAll('"', '""')}" t
       WHERE to_jsonb(t)::text LIKE '%' || $1 || '%'
          OR to_jsonb(t)::text LIKE '%' || $2 || '%'`,
      [first.id, first.email],
    );
    expect(remaining.rows, tablename).toEqual([]);
  }
  for (const table of [
    'import_mapping',
    'webhook_event',
    'temporary_files',
    'operation_rate_limit',
  ]) {
    const remaining = await pool.query(`SELECT * FROM "${table}"`);
    expect(remaining.rowCount, table).toBe(1);
  }
  expect(
    (await pool.query('SELECT id FROM verification WHERE id LIKE $1', ['%-0']))
      .rows,
  ).toEqual([]);
  expect(
    (
      await pool.query('SELECT id FROM verification WHERE value = $1', [
        second.id,
      ])
    ).rowCount,
  ).toBe(1);
  expect((await pool.query('SELECT id FROM backup_status')).rowCount).toBe(1);
  expect((await request(1, '/api/account/export')).status).toBe(200);
}, 30000);
