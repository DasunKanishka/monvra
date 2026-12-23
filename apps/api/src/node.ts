import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createPostgresPersistence, migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { createApp } from './app.js';
import { parseEnv } from './env.js';
import { loadLocalEnvFiles } from './load-env.js';
import { logInfo } from './log.js';

loadLocalEnvFiles(
  fileURLToPath(new URL('../../..', import.meta.url)),
  process.env,
);

const env = parseEnv(process.env);
const pool = env.DATABASE_URL
  ? new Pool({ connectionString: env.DATABASE_URL })
  : null;

if (pool) {
  await migratePostgres(pool);
}

const app = createApp({
  env,
  persistence: pool
    ? createPostgresPersistence(pool)
    : {
        health: async () => 'down',
      },
});

serve({ fetch: app.fetch, port: env.PORT }, () => {
  logInfo('api listening', { port: env.PORT, env: env.MONVRA_ENV });
});
