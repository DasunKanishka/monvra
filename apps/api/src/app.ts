import type { PersistencePort } from '@monvra/domain';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv } from './env.js';
import { jsonError } from './errors.js';

type CreateAppOptions = {
  env: Pick<AppEnv, 'MONVRA_ENV'>;
  persistence: PersistencePort;
};

export function createApp({ persistence }: CreateAppOptions) {
  const app = new Hono();

  app.use(
    '*',
    secureHeaders({
      xFrameOptions: 'DENY',
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    }),
  );

  app.get('/health', async (c) => {
    const persistenceHealth = await persistence.health();
    return c.json({
      ok: true as const,
      service: 'monvra-api' as const,
      persistence: persistenceHealth,
    });
  });

  app.notFound(() => jsonError('not_found', 'Route not found', 404));

  return app;
}
