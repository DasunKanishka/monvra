import {
  createPostgresFileStore,
  createPostgresPersistence,
  expirePendingFiles,
  pendingPostgresMigrations,
} from '@monvra/infra-db';
import { Pool } from 'pg';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { parseEnv, type AppEnv } from './env.js';
import { jsonError } from './errors.js';
import { withRequestLogging } from './log.js';
import { secureResponse } from './security-headers.js';

type WorkerEnv = {
  MONVRA_ENV?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  DATABASE_URL?: string;
  MONVRA_OWNER_EMAIL?: string;
  MONVRA_PRIVATE_DATABASE?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  MONVRA_HYPERDRIVE_CACHING_DISABLED?: string;
  HYPERDRIVE?: { connectionString: string };
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
};

function isApiPath(pathname: string): boolean {
  return (
    pathname === '/health' ||
    pathname.startsWith('/health/') ||
    pathname === '/api' ||
    pathname.startsWith('/api/')
  );
}

function configuration(env: WorkerEnv): AppEnv & { DATABASE_URL: string } {
  let databaseUrl = env.DATABASE_URL;
  if (env.HYPERDRIVE) {
    if (env.MONVRA_HYPERDRIVE_CACHING_DISABLED !== 'true') {
      throw new Error('Hyperdrive query caching must be disabled');
    }
    databaseUrl = env.HYPERDRIVE.connectionString;
  }
  if (!databaseUrl) throw new Error('Invalid environment: DATABASE_URL');
  const parsed = parseEnv(
    {
      MONVRA_ENV: env.MONVRA_ENV ?? 'production',
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL,
      DATABASE_URL: databaseUrl,
      MONVRA_OWNER_EMAIL: env.MONVRA_OWNER_EMAIL,
      MONVRA_PRIVATE_DATABASE: env.MONVRA_PRIVATE_DATABASE,
      ...(env.TURNSTILE_SECRET_KEY
        ? { TURNSTILE_SECRET_KEY: env.TURNSTILE_SECRET_KEY }
        : {}),
      ...(env.TURNSTILE_SITE_KEY
        ? { TURNSTILE_SITE_KEY: env.TURNSTILE_SITE_KEY }
        : {}),
    },
    { hyperdrive: Boolean(env.HYPERDRIVE) },
  );
  return { ...parsed, DATABASE_URL: parsed.DATABASE_URL ?? databaseUrl };
}

async function withPool<T>(
  env: AppEnv & { DATABASE_URL: string },
  work: (pool: Pool) => Promise<T>,
): Promise<T> {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 10_000,
  });
  let closing = false;
  pool.on('error', (error) => {
    // Workers can report an already closed socket during normal pool shutdown.
    if (closing && error.message === 'This socket has been closed.') return;
    console.error('Database connection was lost.');
  });
  try {
    return await work(pool);
  } finally {
    closing = true;
    await pool.end();
  }
}

const worker = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (!isApiPath(url.pathname) && env.ASSETS) {
      let asset = await env.ASSETS.fetch(request);
      if (
        (url.pathname.startsWith('/assets/') ||
          url.pathname.startsWith('/brand/')) &&
        (asset.headers.get('content-type') ?? '').includes('text/html')
      ) {
        await asset.body?.cancel();
        asset = jsonError('not_found', 'Route not found', 404);
      }
      return secureResponse(asset, {
        production: (env.MONVRA_ENV ?? 'production') === 'production',
        kind: 'web',
        pathname: url.pathname,
        turnstileEnabled: Boolean(env.TURNSTILE_SITE_KEY),
      });
    }

    let config: AppEnv & { DATABASE_URL: string };
    try {
      config = configuration(env);
    } catch {
      return secureResponse(
        jsonError('unavailable', 'The service is not configured', 503),
        {
          production: (env.MONVRA_ENV ?? 'production') === 'production',
          kind: 'api',
          pathname: url.pathname,
        },
      );
    }

    try {
      return await withPool(config, async (pool) => {
        const production = config.MONVRA_ENV === 'production';
        const app = createApp({
          env: config,
          persistence: createPostgresPersistence(pool),
          database: pool,
          files: createPostgresFileStore(pool),
          requireCurrentMigrations: production,
          cloudflareWorker: true,
          auth: createAuth({
            database: pool,
            secret: config.BETTER_AUTH_SECRET,
            baseURL: config.BETTER_AUTH_URL ?? url.origin,
            secureCookies: production,
            production,
            ownerEmail: config.MONVRA_OWNER_EMAIL,
            turnstileSecret: config.TURNSTILE_SECRET_KEY,
          }),
          turnstileSiteKey: config.TURNSTILE_SITE_KEY,
        });
        const response = await app.fetch(request);
        // Finish consuming the response before closing request-bound connections.
        const body =
          response.body === null ? null : await response.arrayBuffer();
        return new Response(body, response);
      });
    } catch {
      console.error('Worker request failed');
      return secureResponse(
        jsonError('unavailable', 'The service is unavailable', 503),
        {
          production: (env.MONVRA_ENV ?? 'production') === 'production',
          kind: 'api',
          pathname: url.pathname,
        },
      );
    }
  },

  async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
    const config = configuration(env);
    await withPool(config, async (pool) => {
      if ((await pendingPostgresMigrations(pool)).length === 0) {
        await expirePendingFiles(pool);
      }
    });
  },
};

export default {
  ...worker,
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    return withRequestLogging(
      async () => {
        try {
          return await worker.fetch(request, env);
        } catch {
          return secureResponse(
            jsonError('internal_error', 'An unexpected error occurred', 500),
            {
              production: (env.MONVRA_ENV ?? 'production') === 'production',
              kind: isApiPath(pathname) ? 'api' : 'web',
              pathname,
            },
          );
        }
      },
      isApiPath(pathname) ? 'unmatched' : 'static',
    );
  },
};
