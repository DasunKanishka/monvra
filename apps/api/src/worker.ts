import { createD1Persistence } from '@monvra/infra-db';
import { createApp } from './app.js';
import { parseEnv } from './env.js';

type WorkerEnv = {
  MONVRA_ENV?: string;
  BETTER_AUTH_SECRET?: string;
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
    });
    const persistence = env.DB
      ? createD1Persistence(env.DB)
      : { health: async () => 'down' as const };

    return createApp({ env: parsed, persistence }).fetch(request);
  },
};
