import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import {
  createPostgresFileStore,
  createPostgresPersistence,
  migratePostgres,
} from '@monvra/infra-db';
import pg from 'pg';
import { createApp } from './src/app.js';
import { createAuth } from './src/auth.js';
import { withStaticWeb } from './src/static-web.js';

// Browser tests always create and drop their own database.
const databaseUrl = new URL(
  process.env.MONVRA_E2E_DATABASE_URL ??
    'postgres://monvra:monvra@127.0.0.1:5432/postgres',
);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(databaseUrl.hostname)) {
  throw new Error('Browser tests require a local PostgreSQL server');
}
const port = 4173;
const origin = `http://127.0.0.1:${port}`;
const databaseName = `monvra_e2e_${randomUUID().replaceAll('-', '')}`;
const admin = new pg.Client({ connectionString: databaseUrl.toString() });
await admin.connect();
await admin.query(`CREATE DATABASE ${databaseName}`);
databaseUrl.pathname = `/${databaseName}`;
const pool = new pg.Pool({ connectionString: databaseUrl.toString() });
pool.on('error', () => {
  console.error('Database connection was lost.');
});
await migratePostgres(pool);

const secret = randomBytes(32).toString('hex');
const app = createApp({
  env: {
    MONVRA_ENV: 'test',
    PORT: port,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: origin,
  },
  persistence: createPostgresPersistence(pool),
  auth: createAuth({
    database: pool,
    secret,
    baseURL: origin,
    rateLimit: false,
  }),
  database: pool,
  files: createPostgresFileStore(pool),
});

const originalInfo = console.info;
console.info = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].includes('"message":"request"')) {
    return;
  }
  originalInfo(...args);
};

const server = serve(
  {
    fetch: withStaticWeb(
      (request: Request, bindings?: Parameters<typeof app.fetch>[1]) =>
        app.fetch(request, bindings),
      fileURLToPath(new URL('../web/dist', import.meta.url)),
    ),
    port,
    hostname: '127.0.0.1',
  },
  () => console.log('Isolated browser test server ready'),
);

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close(() => {
    void (async () => {
      await pool.end();
      // Wait for PostgreSQL to observe the closed connections before dropping.
      for (let attempt = 0; attempt < 50; attempt++) {
        const remaining = await admin.query(
          'SELECT 1 FROM pg_stat_activity WHERE datname = $1',
          [databaseName],
        );
        if (remaining.rowCount === 0) break;
        await new Promise((done) => setTimeout(done, 100));
      }
      await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
      await admin.end();
      process.exit(0);
    })();
  });
  if ('closeAllConnections' in server) server.closeAllConnections();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
