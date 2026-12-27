import { randomUUID } from 'node:crypto';
import { createPostgresFileStore, migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { hashApiKey } from './api-key-auth.js';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

const lines = (value: string) =>
  value
    .trim()
    .split('\n')
    .map((line) => line.trim());

const publicRoutes = lines(`
ALL /*
GET /api/bot-protection
GET /api/access-policy
GET /health
GET /health/ready
GET /api/v1/openapi.json
`);
// Better Auth handles public sign-in and session-based enrollment and account actions.
const authenticationRoutes = ['ALL /api/auth/*'];
const apiKeyRoutes = lines(`
GET /api/v1/ledger/accounts
GET /api/v1/ledger/categories
GET /api/v1/ledger/transactions
POST /api/v1/ledger/transactions
POST /api/v1/ledger/transactions/:id/reverse
`);
const userRoutes = lines(`
GET /api/workspace
GET /api/backup-status
GET /api/sessions
POST /api/sessions/:id/revoke
GET /api/preferences
POST /api/preferences
GET /api/currencies
GET /api/fx/rates
POST /api/fx/rates
POST /api/fx/convert
GET /api/fx/snapshots
GET /api/account/export
POST /api/account/delete
GET /api/developer-platform/keys
POST /api/developer-platform/keys
POST /api/developer-platform/keys/:id/revoke
GET /api/developer-platform/webhooks
POST /api/developer-platform/webhooks
POST /api/developer-platform/webhooks/:id/disable
GET /api/workspaces
POST /api/households
POST /api/households/invitations/accept
`);
const workspaceRoutes = lines(`
GET /api/ledger/accounts
POST /api/ledger/accounts
GET /api/ledger/categories
POST /api/ledger/categories
GET /api/ledger/transactions
PATCH /api/ledger/transactions/:id/budget
POST /api/ledger/transactions
POST /api/ledger/transactions/:id/reverse
PATCH /api/ledger/journals/:id
POST /api/ledger/reconciliations
POST /api/ledger/reconciliations/:id/clear
POST /api/ledger/reconciliations/:id/finish
POST /api/import/spreadsheet
POST /api/import/preview
GET /api/import/batches/:id
POST /api/import/batches/:id/commit
POST /api/import/batches/:id/reverse
POST /api/import/batches/:id/discard
GET /api/export/transactions.json
GET /api/export/transactions.csv
POST /api/import/restore
POST /api/import/migration/preview
POST /api/import/migration/:id/commit
POST /api/import/migration/:id/discard
GET /api/budget/periods
POST /api/budget/periods
GET /api/budget/envelopes
POST /api/budget/envelopes
POST /api/budget/allocations
POST /api/budget/transfers
GET /api/budget/periods/:id
POST /api/budget/periods/:id/close
GET /api/budget/tags
POST /api/budget/tags
POST /api/budget/transactions/:id/tags
GET /api/budget/watchlists
POST /api/budget/watchlists
GET /api/planning/bills
POST /api/planning/bills
POST /api/planning/occurrences/:id/skip
POST /api/planning/occurrences/:id/link
GET /api/planning/goals
POST /api/planning/goals
POST /api/planning/goals/:id/contributions
GET /api/planning/loans
GET /api/planning/loans/:id
POST /api/planning/loans
POST /api/planning/loan-payments/:id/link
GET /api/planning/cash-flow
GET /api/planning/reminders
GET /api/planning/safe-to-spend
GET /api/planning/recurrence
POST /api/planning/recurrence/accept
POST /api/planning/recurrence/dismiss
GET /api/planning/payoff
PUT /api/planning/payoff/cards/:accountId
GET /api/planning/scenarios
POST /api/planning/scenarios
PUT /api/planning/scenarios/:id
GET /api/planning/scenarios/:id/snapshot
GET /api/investments/portfolios
POST /api/investments/portfolios
GET /api/investments/securities
POST /api/investments/securities
POST /api/investments/prices
POST /api/investments/prices/preview
POST /api/investments/prices/commit
POST /api/investments/trades
GET /api/investments/holdings
GET /api/investments/returns
GET /api/investments/benchmarks
POST /api/investments/benchmarks
GET /api/business/profiles
POST /api/business/profiles
POST /api/business/profiles/:id/accounts
GET /api/business/clients
POST /api/business/clients
GET /api/business/invoices
POST /api/business/invoices
POST /api/business/invoices/:id/send
POST /api/business/invoices/:id/void
POST /api/business/invoices/:id/link
GET /api/business/mileage
POST /api/business/mileage
POST /api/business/mileage/:id/link
GET /api/business/pnl
GET /api/business/cash
POST /api/business/tax-tables
GET /api/business/tax-estimate
GET /api/intelligence/merchants
POST /api/intelligence/merchants
POST /api/intelligence/merchants/:id/aliases
GET /api/intelligence/rules
POST /api/intelligence/rules
GET /api/intelligence/suggestions
POST /api/intelligence/transactions/:id/merchant
POST /api/intelligence/transactions/:id/category
POST /api/import/lines/:id/keep-suggestion
GET /api/intelligence/health-score
GET /api/intelligence/insights
POST /api/intelligence/assistant
GET /api/reports/dashboard
GET /api/reports/overview
GET /api/reports/download.json
GET /api/reports/download.csv
GET /api/reports/download.pdf
GET /api/reports/download.xlsx
GET /api/reports/budget
GET /api/reports/cash
GET /api/reports/investments
GET /api/reports/business
GET /api/households/:id
POST /api/households/:id/invitations
POST /api/households/:id/invitations/:invitationId/revoke
PATCH /api/households/:id/members/:userId
POST /api/households/:id/transfer
DELETE /api/households/:id/members/:userId
DELETE /api/households/:id
GET /api/ledger/transactions/:id/comments
POST /api/ledger/transactions/:id/comments
`);
const enrolledRoutes = [...userRoutes, ...workspaceRoutes];
const inventory = new Map<string, string>([
  ...publicRoutes.map((route) => [route, 'public'] as const),
  ...authenticationRoutes.map((route) => [route, 'authentication'] as const),
  ...apiKeyRoutes.map((route) => [route, 'api-key'] as const),
  ...enrolledRoutes.map((route) => [route, 'enrolled-session'] as const),
]);

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_access_${randomUUID().replaceAll('-', '')}`;
let pool: pg.Pool;
let app: ReturnType<typeof createApp>;
type User = { id: string; cookie: string };
let owner: User;
let outsider: User;
let viewer: User;
let removed: User;
let unverified: User;
const household = 'access-household';
const marker = 'Private household account marker';
let accountId = 'missing';
let transactionId = 'missing';
const origin = 'http://127.0.0.1:5173';

async function request(
  route: string,
  user?: User,
  options: {
    body?: unknown;
    workspace?: string;
    token?: string;
    id?: string;
  } = {},
) {
  const [method, pattern] = route.split(' ') as [string, string];
  const path = pattern
    .replaceAll(':accountId', accountId)
    .replaceAll(':userId', owner?.id ?? 'missing')
    .replaceAll(':invitationId', 'missing')
    .replaceAll(
      ':id',
      options.id ??
        (pattern.startsWith('/api/households/')
          ? household
          : pattern.includes('/transactions/')
            ? transactionId
            : 'missing'),
    );
  const headers: Record<string, string> = { origin };
  if (user) headers.cookie = user.cookie;
  if (options.workspace) headers['x-monvra-workspace'] = options.workspace;
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const write = method !== 'GET';
  if (write) headers['content-type'] = 'application/json';
  return app.request(path, {
    method,
    headers,
    ...(write
      ? { body: JSON.stringify(options.body ?? validBody(route)) }
      : {}),
  });
}

function validBody(route: string): unknown {
  const bodies: Record<string, unknown> = {
    'POST /api/ledger/accounts': {
      name: 'Unauthorized account',
      kind: 'cash',
      currency: 'LKR',
    },
    'POST /api/ledger/categories': { name: 'Food', kind: 'expense' },
    'POST /api/ledger/transactions': {
      date: '2026-12-23',
      kind: 'expense',
      accountId,
      amountMinor: 100,
      currency: 'LKR',
    },
    'POST /api/ledger/transactions/:id/reverse': { date: '2026-12-24' },
    'POST /api/ledger/reconciliations': {
      accountId,
      statementDate: '2026-12-24',
      statementBalanceMinor: 20000,
      statementCurrency: 'LKR',
    },
    'POST /api/ledger/reconciliations/:id/clear': {
      transactionIds: [transactionId],
    },
    'POST /api/import/spreadsheet': { parser: 'xlsx', contentsBase64: 'AAAA' },
    'POST /api/import/preview': {
      accountId,
      parser: 'csv',
      contents: 'Date,Amount,Description\n2026-12-23,-25.00,Market\n',
      mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
    },
    'POST /api/import/migration/preview': {
      source: 'firefly',
      files: [{ name: 'transactions.csv', contents: 'type,amount\n' }],
    },
    'POST /api/budget/periods': {
      startOn: '2026-12-01',
      endOn: '2026-12-31',
      currency: 'LKR',
    },
    'POST /api/budget/envelopes': { name: 'Food' },
    'POST /api/budget/allocations': {
      periodId: 'missing',
      envelopeId: 'missing',
      allocatedMinor: 100,
    },
    'POST /api/budget/transfers': {
      periodId: 'missing',
      fromEnvelopeId: 'first',
      toEnvelopeId: 'second',
      amountMinor: 100,
    },
    'POST /api/budget/tags': { name: 'Tag' },
    'POST /api/budget/transactions/:id/tags': { tagId: 'missing' },
    'POST /api/budget/watchlists': { name: 'Watch', payee: 'Market' },
    'POST /api/planning/recurrence/accept': { candidateId: 'missing' },
    'POST /api/planning/recurrence/dismiss': { candidateId: 'missing' },
    'POST /api/investments/prices/preview': {
      csv: 'ticker,effectiveOn,price\nEXPL,2026-12-24,121.00',
    },
    'POST /api/intelligence/assistant': { query: 'How much did I spend?' },
  };
  return bodies[route.replace('/api/v1/ledger/', '/api/ledger/')] ?? {};
}

async function user(name: string, enrolled = true): Promise<User> {
  const response = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      email: `${name}@example.com`,
      password: 'correct-horse-battery',
    }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { user: { id: string } };
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .join('; ');
  if (enrolled) {
    await pool.query(
      'UPDATE "user" SET "twoFactorEnabled" = true WHERE id = $1',
      [body.user.id],
    );
    await pool.query(
      'UPDATE "session" SET "twoFactorVerified" = true WHERE "userId" = $1',
      [body.user.id],
    );
  }
  return { id: body.user.id, cookie };
}

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  pool = new pg.Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
  const auth = createAuth({
    database: pool,
    secret: 'test-only-better-auth-secret-value',
    baseURL: 'http://127.0.0.1:8787',
    secureCookies: false,
    rateLimit: false,
  });
  app = createApp({
    env: { MONVRA_ENV: 'test', MONVRA_OWNER_EMAIL: 'owner@example.com' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
    files: createPostgresFileStore(pool),
  });
  owner = await user('owner');
  outsider = await user('outsider');
  viewer = await user('viewer');
  removed = await user('removed');
  unverified = await user('unverified', false);
  await pool.query(
    `INSERT INTO workspace (id, kind, name, "ownerUserId")
     VALUES ($1, 'household', 'Access household', $2)`,
    [household, owner.id],
  );
  for (const [member, role] of [
    [owner, 'owner'],
    [viewer, 'viewer'],
    [removed, 'editor'],
  ] as const) {
    await pool.query(
      `INSERT INTO workspace_membership (id, "workspaceId", "userId", role)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), household, member.id, role],
    );
  }
  const account = await request('POST /api/ledger/accounts', owner, {
    workspace: household,
    body: { name: marker, kind: 'cash', currency: 'LKR' },
  });
  expect(account.status).toBe(200);
  accountId = ((await account.json()) as { id: string }).id;
  const transaction = await request('POST /api/ledger/transactions', owner, {
    workspace: household,
    body: {
      date: '2026-12-23',
      kind: 'opening_balance',
      accountId,
      amountMinor: 20000,
      currency: 'LKR',
    },
  });
  expect(transaction.status).toBe(200);
  transactionId = (
    await pool.query<{ id: string }>(
      'SELECT id FROM ledger_transaction WHERE "workspaceId" = $1',
      [household],
    )
  ).rows[0]!.id;
  await pool.query(
    'DELETE FROM workspace_membership WHERE "workspaceId" = $1 AND "userId" = $2',
    [household, removed.id],
  );
}, 30000);

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
});

test('every registered route has an access-control classification', () => {
  const registered = [
    ...new Set(app.routes.map((route) => `${route.method} ${route.path}`)),
  ].sort();
  expect(registered).toEqual([...inventory.keys()].sort());
});

test('public routes respond without authentication', async () => {
  for (const route of publicRoutes.filter((item) => item !== 'ALL /*')) {
    expect((await request(route)).status, route).toBe(200);
  }
});

test('protected routes reject unauthenticated users', async () => {
  const failures: string[] = [];
  for (const route of [...enrolledRoutes, ...apiKeyRoutes]) {
    const response = await request(route);
    if (response.status !== 401) failures.push(`${route}: ${response.status}`);
  }
  expect(failures).toEqual([]);
});

test('protected routes reject sessions without a verified second factor', async () => {
  const failures: string[] = [];
  try {
    for (const enabled of [false, true]) {
      await pool.query(
        'UPDATE "user" SET "twoFactorEnabled" = $2 WHERE id = $1',
        [unverified.id, enabled],
      );
      for (const route of enrolledRoutes) {
        const response = await request(route, unverified);
        if (response.status !== 403)
          failures.push(`${route}: ${response.status}`);
      }
    }
  } finally {
    await pool.query(
      'UPDATE "user" SET "twoFactorEnabled" = false WHERE id = $1',
      [unverified.id],
    );
  }
  expect(failures).toEqual([]);
});

async function householdSnapshot() {
  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'workspaceId'
     ORDER BY table_name`,
  );
  const snapshot: Record<string, unknown> = {};
  for (const { table_name } of tables.rows) {
    snapshot[table_name] = (
      await pool.query(
        `SELECT to_jsonb(t)::text AS row FROM "${table_name}" t
         WHERE "workspaceId" = $1 ORDER BY 1`,
        [household],
      )
    ).rows;
  }
  snapshot.workspace = (
    await pool.query('SELECT * FROM workspace WHERE id = $1', [household])
  ).rows;
  return snapshot;
}

test.each(['outsider', 'removed'])(
  '%s cannot access household routes across modules',
  async (kind) => {
    const actor = kind === 'outsider' ? outsider : removed;
    const before = await householdSnapshot();
    const failures: string[] = [];
    for (const route of workspaceRoutes) {
      const response = await request(route, actor, { workspace: household });
      const text = await response.text();
      if (![403, 404].includes(response.status) || text.includes(marker)) {
        failures.push(`${route}: ${response.status} ${text.slice(0, 160)}`);
      }
    }
    expect(failures).toEqual([]);
    expect(await householdSnapshot()).toEqual(before);
  },
);

test('viewers can read household records but cannot write', async () => {
  const read = await request('GET /api/ledger/accounts', viewer, {
    workspace: household,
  });
  expect(read.status).toBe(200);
  expect(await read.text()).toContain(marker);
  const before = await householdSnapshot();
  const failures: string[] = [];
  // These POST endpoints calculate previews or answers without changing records.
  const readOnlyPosts = [
    'POST /api/investments/prices/preview',
    'POST /api/intelligence/assistant',
  ];
  for (const route of readOnlyPosts) {
    const response = await request(route, viewer, { workspace: household });
    expect(response.status, route).toBe(200);
  }
  for (const route of workspaceRoutes.filter(
    (item) => !item.startsWith('GET ') && !readOnlyPosts.includes(item),
  )) {
    const response = await request(route, viewer, { workspace: household });
    const text = await response.text();
    if (![403, 404].includes(response.status)) {
      failures.push(`${route}: ${response.status} ${text.slice(0, 160)}`);
    }
  }
  expect(failures).toEqual([]);
  expect(await householdSnapshot()).toEqual(before);
});

test('user-scoped routes keep other users and households private', async () => {
  for (const actor of [outsider, removed]) {
    for (const route of userRoutes.filter((item) => item.startsWith('GET '))) {
      const response = await request(route, actor, { workspace: household });
      expect(await response.text(), route).not.toContain(marker);
    }
  }
  const sessions = await pool.query<{ id: string }>(
    'SELECT id FROM "session" WHERE "userId" = $1',
    [owner.id],
  );
  const revoked = await request('POST /api/sessions/:id/revoke', outsider, {
    id: sessions.rows[0]!.id,
  });
  expect(revoked.status).toBe(404);
});

test('API-key routes enforce bearer authentication, scopes, and revocation', async () => {
  const readToken = `mvk_${randomUUID()}`;
  const writeToken = `mvk_${randomUUID()}`;
  for (const [token, scope] of [
    [readToken, 'ledger:read'],
    [writeToken, 'ledger:write'],
  ]) {
    await pool.query(
      `INSERT INTO api_key (id, "ownerUserId", name, prefix, "keyHash", scope)
       VALUES ($1, $2, 'Synthetic', 'mvk_', $3, $4)`,
      [randomUUID(), viewer.id, hashApiKey(token!), scope],
    );
  }
  for (const route of apiKeyRoutes) {
    expect((await request(route, owner)).status, route).toBe(401);
    const response = await request(route, undefined, {
      workspace: household,
      token: readToken,
    });
    expect(response.status, route).toBe(route.startsWith('GET ') ? 200 : 403);
    if (!route.startsWith('GET ')) {
      expect(
        (
          await request(route, undefined, {
            workspace: household,
            token: writeToken,
          })
        ).status,
        route,
      ).toBe(403);
    }
  }
  expect(
    (
      await request('GET /api/ledger/accounts', undefined, {
        token: writeToken,
      })
    ).status,
  ).toBe(401);
  await pool.query('UPDATE api_key SET "revokedAt" = CURRENT_TIMESTAMP');
  for (const route of apiKeyRoutes) {
    expect(
      (await request(route, undefined, { token: writeToken })).status,
      route,
    ).toBe(401);
  }
});

test('authentication routes do not return a session to anonymous users', async () => {
  const anonymous = await app.request('/api/auth/get-session');
  expect(await anonymous.json()).toBeNull();
  const sessions = await app.request('/api/auth/list-sessions');
  expect(sessions.status).toBe(401);
});
