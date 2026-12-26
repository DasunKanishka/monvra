import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import {
  createPostgresPersistence,
  migratePostgres,
  pendingPostgresMigrations,
} from '@monvra/infra-db';
import { createFilesystemStore } from '@monvra/infra-files';
import { Pool } from 'pg';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { parseEnv } from './env.js';
import { loadLocalEnvFiles } from './load-env.js';
import { logInfo } from './log.js';

loadLocalEnvFiles(
  fileURLToPath(new URL('../../..', import.meta.url)),
  process.env,
);

let env: ReturnType<typeof parseEnv>;
try {
  env = parseEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid environment');
  process.exit(1);
}
const pool = env.DATABASE_URL
  ? new Pool({ connectionString: env.DATABASE_URL })
  : null;

if (pool) {
  if (env.MONVRA_ENV === 'production') {
    try {
      const pending = await pendingPostgresMigrations(pool);
      if (pending.length) {
        console.error(
          'Database migrations are pending. Run the upgrade command before using Monvra.',
        );
      }
    } catch {
      console.error('Could not check database migrations.');
    }
  } else {
    await migratePostgres(pool);
  }
}

const persistence = pool
  ? createPostgresPersistence(pool)
  : {
      health: async () => 'down' as const,
    };

const app = pool
  ? createApp({
      env,
      persistence,
      auth: createAuth({
        database: pool,
        secret: env.BETTER_AUTH_SECRET,
        baseURL: env.BETTER_AUTH_URL ?? `http://127.0.0.1:${env.PORT}`,
        secureCookies: env.MONVRA_ENV === 'production',
        production: env.MONVRA_ENV === 'production',
        ownerEmail: env.MONVRA_OWNER_EMAIL,
        turnstileSecret: env.TURNSTILE_SECRET_KEY,
      }),
      database: pool,
      requireCurrentMigrations: env.MONVRA_ENV === 'production',
      files: createFilesystemStore(
        process.env.MONVRA_FILES_DIR ??
          fileURLToPath(new URL('../../../data', import.meta.url)),
      ),
      turnstileSiteKey: env.TURNSTILE_SITE_KEY,
    })
  : createApp({
      env,
      persistence,
    });

serve({ fetch: app.fetch, port: env.PORT }, () => {
  logInfo('api listening', { port: env.PORT, env: env.MONVRA_ENV });
});
