import type { PersistencePort } from '@monvra/domain';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { createAuth } from './auth.js';
import type { AppEnv } from './env.js';
import { jsonError } from './errors.js';

type AuthInstance = ReturnType<typeof createAuth>;

type CreateAppOptions = {
  env: Pick<AppEnv, 'MONVRA_ENV'>;
  persistence: PersistencePort;
  auth?: AuthInstance | undefined;
};

export function createApp({ persistence, auth }: CreateAppOptions) {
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

  if (auth) {
    // Source: https://better-auth.com/docs/integrations/hono
    app.all('/api/auth/*', (c) => auth.handler(c.req.raw));
  }

  app.notFound(() => jsonError('not_found', 'Route not found', 404));

  return app;
}
