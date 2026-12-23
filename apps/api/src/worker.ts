import { createD1Persistence } from '@monvra/infra-db';
import { createApp } from './app.js';
import { parseEnv } from './env.js';

type WorkerEnv = {
  MONVRA_ENV?: string;
  DB?: {
    prepare(sql: string): {
      first(): Promise<unknown>;
    };
  };
};

export default {
  fetch(request: Request, env: WorkerEnv) {
    const parsed = parseEnv({ MONVRA_ENV: env.MONVRA_ENV ?? 'production' });
    const persistence = env.DB
      ? createD1Persistence(env.DB)
      : { health: async () => 'down' as const };

    return createApp({ env: parsed, persistence }).fetch(request);
  },
};
