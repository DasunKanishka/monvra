import type { PersistencePort } from '@monvra/domain';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { Pool } from 'pg';
import type { MonvraAuth } from './auth.js';
import type { AppEnv } from './env.js';
import { jsonError } from './errors.js';
import { parsePreferencesUpdate, type UserPreferences } from './preferences.js';

type AuthInstance = MonvraAuth;

type CreateAppOptions = {
  env: Pick<AppEnv, 'MONVRA_ENV'>;
  persistence: PersistencePort;
  auth?: AuthInstance | undefined;
  database?: Pool | undefined;
};

export function createApp({ persistence, auth, database }: CreateAppOptions) {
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
    const authApi = auth;
    // Source: https://better-auth.com/docs/integrations/hono
    app.all('/api/auth/*', (c) => authApi.handler(c.req.raw));

    async function requireEnrolledSession(headers: Headers) {
      const session = await authApi.api.getSession({ headers });
      if (!session) {
        return {
          error: jsonError('unauthenticated', 'Authentication required', 401),
        };
      }
      if (
        !session.user.twoFactorEnabled ||
        session.session.twoFactorVerified !== true
      ) {
        return {
          error: jsonError(
            'two_factor_required',
            'Authenticator enrollment and verification are required',
            403,
          ),
        };
      }
      return { session };
    }

    // Source: https://better-auth.com/docs/concepts/session-management
    app.get('/api/workspace', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      return c.json({ ok: true as const });
    });

    app.get('/api/sessions', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      const sessions = await authApi.api.listSessions({
        headers: c.req.raw.headers,
      });
      return c.json({
        sessions: sessions.map((item) => ({
          id: item.id,
          createdAt: item.createdAt,
          expiresAt: item.expiresAt,
          userAgent: item.userAgent ?? null,
          current: item.id === result.session.session.id,
        })),
      });
    });

    app.post('/api/sessions/:id/revoke', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      const sessions = await authApi.api.listSessions({
        headers: c.req.raw.headers,
      });
      const target = sessions.find((item) => item.id === c.req.param('id'));
      if (!target) {
        return jsonError('not_found', 'Session not found', 404);
      }
      if (target.id === result.session.session.id) {
        return jsonError(
          'invalid_session',
          'Use sign out to end the current session',
          400,
        );
      }
      await authApi.api.revokeSession({
        body: { token: target.token },
        headers: c.req.raw.headers,
      });
      return c.json({ ok: true as const });
    });

    async function readPreferences(
      userId: string,
    ): Promise<UserPreferences | null> {
      if (!database) {
        return null;
      }
      const result = await database.query<{
        name: string;
        locale: string;
        timeZone: string;
        primaryCurrency: string;
      }>(
        'SELECT name, locale, "timeZone", "primaryCurrency" FROM "user" WHERE id = $1',
        [userId],
      );
      const row = result.rows[0];
      if (!row || row.locale !== 'en') {
        return null;
      }
      return {
        name: row.name,
        locale: 'en',
        timeZone: row.timeZone,
        primaryCurrency: row.primaryCurrency,
      };
    }

    app.get('/api/preferences', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      const preferences = await readPreferences(result.session.user.id);
      if (!preferences) {
        return jsonError('not_found', 'Preferences not found', 404);
      }
      return c.json(preferences);
    });

    app.post('/api/preferences', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError('invalid_preferences', 'Preferences are invalid', 400);
      }
      const parsed = parsePreferencesUpdate(body);
      if (!parsed) {
        return jsonError('invalid_preferences', 'Preferences are invalid', 400);
      }
      if (!database) {
        return jsonError('not_found', 'Preferences not found', 404);
      }
      await database.query(
        'UPDATE "user" SET name = $1, locale = $2, "timeZone" = $3, "primaryCurrency" = $4, "updatedAt" = CURRENT_TIMESTAMP WHERE id = $5',
        [
          parsed.name,
          parsed.locale,
          parsed.timeZone,
          parsed.primaryCurrency,
          result.session.user.id,
        ],
      );
      return c.json(parsed);
    });
  } else {
    app.get('/api/workspace', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/sessions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/preferences', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/preferences', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
  }

  app.notFound(() => jsonError('not_found', 'Route not found', 404));

  return app;
}
