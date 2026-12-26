import { createD1Persistence } from '@monvra/infra-db';
import { createApp } from './app.js';
import { parseEnv } from './env.js';

type WorkerEnv = {
  MONVRA_ENV?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  DATABASE_URL?: string;
  MONVRA_OWNER_EMAIL?: string;
  DB?: {
    prepare(sql: string): {
      first(): Promise<unknown>;
    };
  };
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
};

function isApiPath(pathname: string): boolean {
  return pathname === '/health' || pathname.startsWith('/api/');
}

export default {
  fetch(request: Request, env: WorkerEnv) {
    const url = new URL(request.url);

    if (!isApiPath(url.pathname) && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    const parsed = parseEnv({
      MONVRA_ENV: env.MONVRA_ENV ?? 'production',
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL,
      DATABASE_URL: env.DATABASE_URL,
      MONVRA_OWNER_EMAIL: env.MONVRA_OWNER_EMAIL,
    });
    const persistence = env.DB
      ? createD1Persistence(env.DB)
      : { health: async () => 'down' as const };

    return createApp({ env: parsed, persistence }).fetch(request);
  },
};
