import type { PersistencePort } from '@monvra/domain';
import { Hono } from 'hono';
import { matchedRoutes } from 'hono/route';
import { HTTPException } from 'hono/http-exception';
import { logInfo, logRequest } from './log.js';
import { secureResponse } from './security-headers.js';
import { requestLimits } from './request-limits.js';
import type { Pool } from 'pg';
import type { MonvraAuth } from './auth.js';
import type { AppEnv } from './env.js';
import {
  createPostgresFileStore,
  expirePendingFiles,
  pendingPostgresMigrations,
} from '@monvra/infra-db';
import { jsonError } from './errors.js';
import { readBackupStatus } from './backup-status.js';
import {
  createConversionSnapshot,
  createMoney,
  listCurrencies,
  selectRate,
} from '@monvra/domain';
import {
  overrideRatio,
  parseConvert,
  parseRateCreate,
  asDateOnly,
  serializeRate,
  toDatedRate,
  type RateRow,
} from './fx.js';
import type { FileStore } from '@monvra/infra-files';
import {
  createMemoryFileStore,
  registerImportRoutes,
} from './import-export.js';
import {
  deleteOwnerStatementFiles,
  listOwnerImportBatchIds,
  loadOwnerImportExport,
} from './import-export.js';
import {
  deleteOwnerMigrationFiles,
  listOwnerMigrationBatchIds,
  loadOwnerMigrationExport,
  registerMigrationRoutes,
} from './migration.js';
import { loadOwnerBudgetExport, registerBudgetRoutes } from './budgeting.js';
import { loadOwnerPlanningExport, registerPlanningRoutes } from './planning.js';
import { registerRecurrenceRoutes } from './recurrence-detect.js';
import { registerLoanPayoffRoutes } from './loan-payoff.js';
import {
  loadOwnerLongTermExport,
  registerLongTermPlanningRoutes,
} from './long-term-planning.js';
import {
  loadOwnerInvestmentsExport,
  registerInvestmentsRoutes,
} from './investments.js';
import { loadOwnerBusinessExport, registerBusinessRoutes } from './business.js';
import {
  loadOwnerIntelligenceExport,
  registerIntelligenceRoutes,
} from './intelligence.js';
import { registerReportingRoutes } from './reporting.js';
import {
  loadHouseholdExport,
  ownerHasHouseholdMembers,
  reassignHouseholdActor,
  registerHouseholdRoutes,
} from './household.js';
import {
  hashApiKey,
  readBearerToken,
  requireApiKeyActor,
} from './api-key-auth.js';
import {
  loadDeveloperPlatformExport,
  registerDeveloperPlatformRoutes,
} from './developer-platform.js';
import { loadOwnerLedgerExport, registerLedgerRoutes } from './ledger.js';
import { publicLedgerOpenApi } from './openapi.js';
import { parsePreferencesUpdate, type UserPreferences } from './preferences.js';
import { dispatchLedgerWebhooks } from './webhooks.js';

type AuthInstance = MonvraAuth;

type CreateAppOptions = {
  env: Pick<AppEnv, 'MONVRA_ENV'> &
    Partial<
      Pick<
        AppEnv,
        'MONVRA_OWNER_EMAIL' | 'BETTER_AUTH_URL' | 'MONVRA_TRUSTED_PROXIES'
      >
    >;
  persistence: PersistencePort;
  auth?: AuthInstance | undefined;
  database?: Pool | undefined;
  files?: FileStore | undefined;
  turnstileSiteKey?: string | undefined;
  requireCurrentMigrations?: boolean | undefined;
  cloudflareWorker?: boolean | undefined;
};

export function createApp({
  env,
  persistence,
  auth,
  database,
  files,
  turnstileSiteKey,
  requireCurrentMigrations = false,
  cloudflareWorker = false,
}: CreateAppOptions) {
  const allowLoopbackHttp = env.MONVRA_ENV !== 'production';
  const app = new Hono();
  const fileStore: FileStore =
    env.MONVRA_ENV === 'production' && database
      ? createPostgresFileStore(database)
      : (files ?? createMemoryFileStore());

  app.onError((error) => {
    if (error instanceof HTTPException && error.status < 500) {
      return error.getResponse();
    }
    return jsonError('internal_error', 'An unexpected error occurred', 500);
  });

  app.use('*', async (c, next) => {
    const requestId = crypto.randomUUID();
    const started = performance.now();
    await next();
    c.header('x-request-id', requestId);
    const matched = matchedRoutes(c)
      .filter((route) => route.method !== 'ALL' || route.path === '/api/auth/*')
      .at(-1);
    logRequest({
      requestId,
      route: matched?.path ?? 'unmatched',
      status: c.res.status,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    });
  });

  app.use('*', async (c, next) => {
    const request = c.req.raw;
    const path = new URL(request.url).pathname;
    const bearerApi =
      path.startsWith('/api/v1/') && Boolean(readBearerToken(request.headers));
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      request.headers.has('cookie') &&
      !bearerApi
    ) {
      const origin = request.headers.get('origin');
      const referer = request.headers.get('referer');
      let source = origin;
      if (source === null && referer !== null) {
        try {
          source = new URL(referer).origin;
        } catch {
          source = 'null';
        }
      }
      const allowed =
        env.MONVRA_ENV === 'production'
          ? [
              env.BETTER_AUTH_URL
                ? new URL(env.BETTER_AUTH_URL).origin
                : new URL(request.url).origin,
            ]
          : [
              'http://127.0.0.1:5173',
              'http://127.0.0.1:4173',
              'http://127.0.0.1:8787',
              'http://localhost:5173',
              'http://localhost:4173',
              'http://localhost:8787',
              new URL(request.url).origin,
              ...(env.BETTER_AUTH_URL
                ? [new URL(env.BETTER_AUTH_URL).origin]
                : []),
            ];
      const fetchSite = request.headers.get('sec-fetch-site');
      if (
        (source !== null && !allowed.includes(source)) ||
        (source === null &&
          (fetchSite === 'cross-site' || fetchSite === 'same-site'))
      ) {
        c.res = jsonError(
          'invalid_origin',
          'Request origin is not allowed',
          403,
        );
      } else {
        await next();
      }
    } else {
      await next();
    }
    c.res = secureResponse(c.res, {
      production: env.MONVRA_ENV === 'production',
      kind: 'api',
      pathname: path,
    });
  });

  if (env.MONVRA_ENV === 'production' && requireCurrentMigrations) {
    app.use('*', async (c, next) => {
      if (c.req.path === '/health' || c.req.path === '/health/ready') {
        await next();
        return;
      }
      let ready: boolean;
      try {
        ready =
          Boolean(database) &&
          (await pendingPostgresMigrations(database!)).length === 0;
      } catch {
        ready = false;
      }
      if (!ready) {
        c.header('Cache-Control', 'no-store');
        return jsonError(
          'unavailable',
          'The service is unavailable until the database is ready',
          503,
        );
      }
      await next();
    });
  }

  if (env.MONVRA_ENV === 'production') {
    app.use('/api/v1/*', async (c, next) => {
      const authorization = c.req.header('authorization');
      if (authorization) {
        const token = readBearerToken(c.req.raw.headers);
        if (token && database) {
          const owner = env.MONVRA_OWNER_EMAIL?.trim().toLowerCase();
          const result = await database.query<{ email: string }>(
            `SELECT u.email FROM "api_key" k
             JOIN "user" u ON u.id = k."ownerUserId"
             WHERE k."keyHash" = $1 AND k."revokedAt" IS NULL`,
            [hashApiKey(token)],
          );
          const email = result.rows[0]?.email.toLowerCase();
          if (email && (!owner || email !== owner)) {
            return jsonError(
              'forbidden',
              'This private pilot is limited to its owner',
              403,
            );
          }
        }
      }
      await next();
    });
  }

  app.use(
    '*',
    requestLimits({
      auth,
      database,
      trustedProxies: env.MONVRA_TRUSTED_PROXIES,
      cloudflareWorker,
    }),
  );

  app.get('/api/bot-protection', (c) =>
    c.json({ turnstileSiteKey: turnstileSiteKey ?? null }),
  );

  app.get('/api/access-policy', async (c) => {
    c.header('Cache-Control', 'no-store');
    if (env.MONVRA_ENV !== 'production') {
      return c.json({ privatePilot: false, registrationAvailable: true });
    }
    let registrationAvailable = false;
    if (database) {
      try {
        const users = await database.query('SELECT 1 FROM "user" LIMIT 1');
        registrationAvailable = users.rowCount === 0;
      } catch {
        registrationAvailable = false;
      }
    }
    return c.json({ privatePilot: true, registrationAvailable });
  });

  app.get('/health', async (c) => {
    const persistenceHealth = await persistence.health();
    return c.json({
      ok: true as const,
      service: 'monvra-api' as const,
      persistence: persistenceHealth,
    });
  });

  app.get('/health/ready', async () => {
    let ready = false;
    try {
      if (database) {
        await database.query('SELECT 1');
        ready = (await pendingPostgresMigrations(database)).length === 0;
      }
    } catch {
      ready = false;
    }
    return Response.json(
      { ok: ready },
      {
        status: ready ? 200 : 503,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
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
    app.get('/api/backup-status', async (c) => {
      c.header('Cache-Control', 'no-store');
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) return result.error;
      if (env.MONVRA_ENV !== 'production') return c.body(null, 204);
      const owner = env.MONVRA_OWNER_EMAIL?.trim().toLowerCase();
      const email = result.session.user.email?.trim().toLowerCase();
      if (!owner || email !== owner) {
        return jsonError(
          'forbidden',
          'Backup status is available only to the owner',
          403,
        );
      }
      if (!database) {
        return jsonError('unavailable', 'Backup status is unavailable', 503);
      }
      return c.json(await readBackupStatus(database));
    });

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

    app.get('/api/currencies', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      return c.json({ currencies: listCurrencies() });
    });

    app.get('/api/fx/rates', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      if (!database) {
        return jsonError('not_found', 'FX rates are unavailable', 404);
      }
      const rows = await database.query<RateRow>(
        'SELECT id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt" FROM "fx_rate" WHERE "userId" = $1 ORDER BY "effectiveOn" DESC, "recordedAt" DESC',
        [result.session.user.id],
      );
      return c.json({ rates: rows.rows.map(serializeRate) });
    });

    app.post('/api/fx/rates', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError('invalid_rate', 'Rate is invalid', 400);
      }
      const parsed = parseRateCreate(body);
      if (!parsed) {
        return jsonError('invalid_rate', 'Rate is invalid', 400);
      }
      if (!database) {
        return jsonError('not_found', 'FX rates are unavailable', 404);
      }
      const inserted = await database.query<RateRow>(
        'INSERT INTO "fx_rate" (id, "userId", "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn") VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt"',
        [
          crypto.randomUUID(),
          result.session.user.id,
          parsed.baseCurrency,
          parsed.quoteCurrency,
          parsed.numerator,
          parsed.denominator,
          'manual',
          parsed.effectiveOn,
        ],
      );
      const row = inserted.rows[0];
      if (!row) {
        return jsonError('not_found', 'Rate could not be stored', 500);
      }
      return c.json(serializeRate(row));
    });

    app.post('/api/fx/convert', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError('invalid_conversion', 'Conversion is invalid', 400);
      }
      const parsed = parseConvert(body);
      if (!parsed) {
        return jsonError('invalid_conversion', 'Conversion is invalid', 400);
      }
      if (!database) {
        return jsonError('not_found', 'FX conversion is unavailable', 404);
      }

      const history = await database.query<RateRow>(
        'SELECT id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt" FROM "fx_rate" WHERE "userId" = $1',
        [result.session.user.id],
      );
      const selected = parsed.overrideRate
        ? null
        : selectRate(
            history.rows.map(toDatedRate),
            parsed.currency,
            parsed.targetCurrency,
            parsed.effectiveOn,
          );
      const rate = parsed.overrideRate
        ? overrideRatio(
            parsed.currency,
            parsed.targetCurrency,
            parsed.overrideRate,
          )
        : selected;
      if (parsed.currency !== parsed.targetCurrency && !rate) {
        return jsonError('missing_rate', 'No usable exchange rate', 400);
      }

      try {
        const snapshot = createConversionSnapshot({
          original: createMoney(parsed.amountMinor, parsed.currency),
          targetCurrency: parsed.targetCurrency,
          rate,
          source: parsed.overrideRate ? 'user_override' : 'manual',
          effectiveOn: parsed.effectiveOn,
        });
        const id = crypto.randomUUID();
        await database.query(
          'INSERT INTO "fx_conversion_snapshot" (id, "userId", "originalAmountMinor", "originalCurrency", "convertedAmountMinor", "convertedCurrency", "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "rateId") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)',
          [
            id,
            result.session.user.id,
            snapshot.original.amountMinor,
            snapshot.original.currency,
            snapshot.converted.amountMinor,
            snapshot.converted.currency,
            snapshot.rate.baseCurrency,
            snapshot.rate.quoteCurrency,
            snapshot.rate.numerator,
            snapshot.rate.denominator,
            snapshot.source,
            snapshot.effectiveOn,
            selected?.id ?? null,
          ],
        );
        return c.json({ id, ...snapshot });
      } catch {
        return jsonError('invalid_conversion', 'Conversion is invalid', 400);
      }
    });

    app.get('/api/fx/snapshots', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      if (!database) {
        return jsonError('not_found', 'FX conversion is unavailable', 404);
      }
      const rows = await database.query<{
        id: string;
        originalAmountMinor: string | number;
        originalCurrency: string;
        convertedAmountMinor: string | number;
        convertedCurrency: string;
        source: string;
        effectiveOn: Date | string;
      }>(
        'SELECT id, "originalAmountMinor", "originalCurrency", "convertedAmountMinor", "convertedCurrency", source, "effectiveOn" FROM "fx_conversion_snapshot" WHERE "userId" = $1 ORDER BY "createdAt" DESC',
        [result.session.user.id],
      );
      return c.json({
        snapshots: rows.rows.map((row) => ({
          id: row.id,
          original: {
            amountMinor: Number(row.originalAmountMinor),
            currency: row.originalCurrency,
          },
          converted: {
            amountMinor: Number(row.convertedAmountMinor),
            currency: row.convertedCurrency,
          },
          source: row.source,
          effectiveOn: asDateOnly(row.effectiveOn),
        })),
      });
    });

    app.get('/api/account/export', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      if (!database) {
        return jsonError('not_found', 'Account export is unavailable', 404);
      }
      const userId = result.session.user.id;
      const user = await database.query<{
        id: string;
        name: string;
        email: string;
        emailVerified: boolean;
        twoFactorEnabled: boolean | null;
        locale: string;
        timeZone: string;
        primaryCurrency: string;
        createdAt: Date;
      }>(
        'SELECT id, name, email, "emailVerified", "twoFactorEnabled", locale, "timeZone", "primaryCurrency", "createdAt" FROM "user" WHERE id = $1',
        [userId],
      );
      const sessions = await database.query<{
        id: string;
        createdAt: Date;
        expiresAt: Date;
        userAgent: string | null;
      }>(
        'SELECT id, "createdAt", "expiresAt", "userAgent" FROM "session" WHERE "userId" = $1 ORDER BY "createdAt"',
        [userId],
      );
      const passkeys = await database.query<{
        id: string;
        name: string | null;
        createdAt: Date | null;
      }>(
        'SELECT id, name, "createdAt" FROM "passkey" WHERE "userId" = $1 ORDER BY "createdAt"',
        [userId],
      );
      const fxRates = await database.query<RateRow>(
        'SELECT id, "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "recordedAt" FROM "fx_rate" WHERE "userId" = $1 ORDER BY "effectiveOn" DESC, "recordedAt" DESC',
        [userId],
      );
      const ledger = await loadOwnerLedgerExport(database, userId);
      const imports = await loadOwnerImportExport(database, userId);
      const migrations = await loadOwnerMigrationExport(database, userId);
      const budgets = await loadOwnerBudgetExport(database, userId);
      const planning = await loadOwnerPlanningExport(database, userId);
      const longTerm = await loadOwnerLongTermExport(database, userId);
      const investments = await loadOwnerInvestmentsExport(database, userId);
      const business = await loadOwnerBusinessExport(database, userId);
      const intelligence = await loadOwnerIntelligenceExport(database, userId);
      const household = await loadHouseholdExport(database, userId);
      const householdRecords = [];
      for (const membership of household.memberships as Array<{
        workspaceId: string;
        kind: string;
      }>) {
        if (membership.kind !== 'household') {
          continue;
        }
        householdRecords.push({
          workspaceId: membership.workspaceId,
          ...(await loadOwnerLedgerExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerImportExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerMigrationExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerBudgetExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerPlanningExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerLongTermExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerInvestmentsExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerBusinessExport(
            database,
            userId,
            membership.workspaceId,
          )),
          ...(await loadOwnerIntelligenceExport(
            database,
            userId,
            membership.workspaceId,
          )),
        });
      }
      const fxSnapshots = await database.query<{
        id: string;
        originalAmountMinor: string | number;
        originalCurrency: string;
        convertedAmountMinor: string | number;
        convertedCurrency: string;
        baseCurrency: string;
        quoteCurrency: string;
        numerator: string | number;
        denominator: string | number;
        source: string;
        effectiveOn: Date | string;
        rateId: string | null;
      }>(
        'SELECT id, "originalAmountMinor", "originalCurrency", "convertedAmountMinor", "convertedCurrency", "baseCurrency", "quoteCurrency", numerator, denominator, source, "effectiveOn", "rateId" FROM "fx_conversion_snapshot" WHERE "userId" = $1 ORDER BY "createdAt" DESC',
        [userId],
      );
      const importMappings = await database.query(
        `SELECT i.id, i."workspaceId", i.name, i."dateColumn", i."amountColumn",
                i."descriptionColumn", i."createdAt"
         FROM import_mapping i
         WHERE i."workspaceId" IN (
           SELECT "workspaceId" FROM workspace_membership WHERE "userId" = $1
         ) OR (i."workspaceId" IS NULL AND i."userId" = $1)
         ORDER BY i."createdAt", i.id`,
        [userId],
      );
      const webhookEvents = await database.query(
        `SELECT e.id, e."endpointId", e."eventType", e.payload, e."attemptCount",
                e."lastStatus", e."nextRetryAt", e."createdAt"
         FROM webhook_event e
         JOIN webhook_endpoint w ON w.id = e."endpointId"
         WHERE w."ownerUserId" = $1
         ORDER BY e."createdAt", e.id`,
        [userId],
      );
      const workspaceInvitations = await database.query(
        `SELECT i.id, i."workspaceId", i."inviteeEmail", i.role, i."expiresAt",
                i."acceptedAt", i."revokedAt", i."invitedByUserId", i."createdAt"
         FROM workspace_invitation i
         JOIN "user" u ON u.id = $1
         WHERE lower(i."inviteeEmail") = lower(u.email)
            OR (i."invitedByUserId" = $1 AND EXISTS (
              SELECT 1 FROM workspace_membership m
              WHERE m."workspaceId" = i."workspaceId" AND m."userId" = $1
            ))
         ORDER BY i."createdAt", i.id`,
        [userId],
      );
      const pendingFiles = await database.query(
        `SELECT "workspaceId", "importBatchId", "migrationBatchId", "createdAt",
                octet_length(contents) AS "sizeBytes"
         FROM temporary_files
         WHERE "userId" = $1
         ORDER BY "createdAt", key`,
        [userId],
      );
      const operationRateLimit = await database.query(
        `SELECT "windowStart", count FROM operation_rate_limit WHERE "userId" = $1`,
        [userId],
      );
      const row = user.rows[0];
      if (!row) {
        return jsonError('not_found', 'Account not found', 404);
      }
      return c.json({
        user: {
          id: row.id,
          name: row.name,
          email: row.email,
          emailVerified: row.emailVerified,
          twoFactorEnabled: Boolean(row.twoFactorEnabled),
          locale: row.locale,
          timeZone: row.timeZone,
          primaryCurrency: row.primaryCurrency,
          createdAt: row.createdAt,
        },
        sessions: sessions.rows,
        passkeys: passkeys.rows,
        fxRates: fxRates.rows.map(serializeRate),
        fxSnapshots: fxSnapshots.rows.map((snapshot) => ({
          id: snapshot.id,
          original: {
            amountMinor: Number(snapshot.originalAmountMinor),
            currency: snapshot.originalCurrency,
          },
          converted: {
            amountMinor: Number(snapshot.convertedAmountMinor),
            currency: snapshot.convertedCurrency,
          },
          rate: {
            baseCurrency: snapshot.baseCurrency,
            quoteCurrency: snapshot.quoteCurrency,
            numerator: Number(snapshot.numerator),
            denominator: Number(snapshot.denominator),
          },
          source: snapshot.source,
          effectiveOn: asDateOnly(snapshot.effectiveOn),
          rateId: snapshot.rateId,
        })),
        ...ledger,
        ...imports,
        ...migrations,
        ...budgets,
        ...planning,
        ...longTerm,
        ...investments,
        ...business,
        ...intelligence,
        ...household,
        householdRecords,
        importMappings: importMappings.rows,
        webhookEvents: webhookEvents.rows,
        workspaceInvitations: workspaceInvitations.rows,
        pendingFiles: pendingFiles.rows,
        operationRateLimit: operationRateLimit.rows,
        ...(database
          ? await loadDeveloperPlatformExport(database, userId)
          : { apiKeys: [], webhooks: [] }),
      });
    });

    app.post('/api/account/delete', async (c) => {
      const result = await requireEnrolledSession(c.req.raw.headers);
      if ('error' in result) {
        return result.error;
      }
      let body: { password?: unknown };
      try {
        body = (await c.req.json()) as { password?: unknown };
      } catch {
        return jsonError(
          'password_required',
          'Password confirmation is required',
          400,
        );
      }
      if (typeof body.password !== 'string' || body.password.length === 0) {
        return jsonError(
          'password_required',
          'Password confirmation is required',
          400,
        );
      }
      const accountFiles = database
        ? (
            await database.query<{ key: string }>(
              `SELECT 'imports/' || "workspaceId" || '/' || id AS key
                 FROM import_batch
                WHERE "userId" = $1 AND "workspaceId" IS NOT NULL
               UNION ALL
               SELECT 'migrations/' || "workspaceId" || '/' || id AS key
                 FROM migration_batch WHERE "userId" = $1`,
              [result.session.user.id],
            )
          ).rows
        : [];
      if (database) {
        if (await ownerHasHouseholdMembers(database, result.session.user.id)) {
          return jsonError(
            'household_owner',
            'Transfer or delete owned households before deleting the account',
            409,
          );
        }
        await reassignHouseholdActor(database, result.session.user.id);
      }
      const batchIds = database
        ? await listOwnerImportBatchIds(database, result.session.user.id)
        : [];
      const migrationBatchIds = database
        ? await listOwnerMigrationBatchIds(database, result.session.user.id)
        : [];
      const headers = new Headers(c.req.raw.headers);
      headers.set('content-type', 'application/json');
      const deleted = await authApi.handler(
        new Request(new URL('/api/auth/delete-user', c.req.url), {
          method: 'POST',
          headers,
          body: JSON.stringify({ password: body.password }),
        }),
      );
      if (!deleted.ok) {
        return jsonError(
          'delete_failed',
          'Could not delete the account. Check the password and try again.',
          deleted.status === 401 ? 401 : 400,
        );
      }
      await deleteOwnerStatementFiles(
        fileStore,
        result.session.user.id,
        batchIds,
      );
      await deleteOwnerMigrationFiles(
        fileStore,
        result.session.user.id,
        migrationBatchIds,
      );
      for (const file of accountFiles) {
        await fileStore.delete(file.key);
      }
      return deleted;
    });

    registerLedgerRoutes(app, {
      database,
      requireEnrolledSession,
      onLedgerEvent: async (event) => {
        if (!database) {
          return;
        }
        try {
          await dispatchLedgerWebhooks(
            database,
            event.userId,
            {
              eventType: event.eventType,
              transactionId: event.transactionId,
              workspaceId: event.workspaceId,
            },
            allowLoopbackHttp,
            { cloudflareWorker },
          );
        } catch {
          logInfo('webhook.failed', { level: 'error' });
        }
      },
    });
    registerLedgerRoutes(app, {
      database,
      prefix: '/api/v1/ledger',
      publicSurface: true,
      requireEnrolledSession: async (headers) => {
        const key = await requireApiKeyActor(database, headers, false);
        if ('error' in key) {
          return key;
        }
        return { session: { user: { id: key.actor.userId } } };
      },
      onLedgerEvent: async (event) => {
        if (!database) {
          return;
        }
        try {
          await dispatchLedgerWebhooks(
            database,
            event.userId,
            {
              eventType: event.eventType,
              transactionId: event.transactionId,
              workspaceId: event.workspaceId,
            },
            allowLoopbackHttp,
            { cloudflareWorker },
          );
        } catch {
          logInfo('webhook.failed', { level: 'error' });
        }
      },
    });
    registerDeveloperPlatformRoutes(app, {
      database,
      requireEnrolledSession,
      allowLoopbackHttp,
    });
    const requireImportSession: typeof requireEnrolledSession = async (
      headers,
    ) => {
      const result = await requireEnrolledSession(headers);
      if (!('error' in result) && database) {
        await expirePendingFiles(database);
        await fileStore.cleanupExpired?.();
      }
      return result;
    };
    registerImportRoutes(app, {
      database,
      files: fileStore,
      requireEnrolledSession: requireImportSession,
    });
    registerMigrationRoutes(app, {
      database,
      files: fileStore,
      requireEnrolledSession: requireImportSession,
      actualBudgetSupported: !cloudflareWorker,
    });
    registerBudgetRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerPlanningRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerRecurrenceRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerLoanPayoffRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerLongTermPlanningRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerInvestmentsRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerBusinessRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerIntelligenceRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerReportingRoutes(app, {
      database,
      requireEnrolledSession,
    });
    registerHouseholdRoutes(app, {
      database,
      requireEnrolledSession,
      production: env.MONVRA_ENV === 'production',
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
    app.get('/api/account/export', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/account/delete', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/currencies', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/fx/rates', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/fx/rates', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/fx/convert', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/fx/snapshots', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/ledger/accounts', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/accounts', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/ledger/categories', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/categories', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/ledger/transactions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/transactions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/transactions/:id/reverse', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.patch('/api/ledger/transactions/:id/budget', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.patch('/api/ledger/journals/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/reconciliations', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/reconciliations/:id/clear', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/reconciliations/:id/finish', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/spreadsheet', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/preview', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/import/batches/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/batches/:id/commit', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/batches/:id/reverse', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/batches/:id/discard', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/export/transactions.json', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/export/transactions.csv', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/restore', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/migration/preview', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/migration/:id/commit', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/migration/:id/discard', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/budget/periods', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/budget/periods/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/periods/:id/close', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/periods', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/budget/envelopes', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/envelopes', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/allocations', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/transfers', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/budget/tags', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/tags', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/budget/watchlists', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/watchlists', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/budget/transactions/:id/tags', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/bills', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/bills', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/occurrences/:id/skip', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/occurrences/:id/link', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/goals', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/goals', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/goals/:id/contributions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/loans', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/loans/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/loans', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/loan-payments/:id/link', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/cash-flow', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/reminders', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/safe-to-spend', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/recurrence', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/recurrence/accept', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/recurrence/dismiss', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/payoff', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.put('/api/planning/payoff/cards/:accountId', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/scenarios', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/planning/scenarios', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.put('/api/planning/scenarios/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/planning/scenarios/:id/snapshot', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/investments/portfolios', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/portfolios', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/investments/securities', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/securities', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/prices', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/prices/preview', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/prices/commit', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/trades', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/investments/holdings', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/investments/returns', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/investments/benchmarks', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/investments/benchmarks', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/profiles', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/profiles', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/profiles/:id/accounts', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/clients', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/clients', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/invoices', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/invoices', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/invoices/:id/send', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/invoices/:id/void', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/invoices/:id/link', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/mileage', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/mileage', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/mileage/:id/link', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/pnl', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/cash', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/business/tax-tables', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/business/tax-estimate', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/intelligence/merchants', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/intelligence/merchants', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/intelligence/merchants/:id/aliases', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/intelligence/rules', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/intelligence/rules', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/intelligence/suggestions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/intelligence/transactions/:id/merchant', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/intelligence/transactions/:id/category', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/intelligence/health-score', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/intelligence/insights', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/intelligence/assistant', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/import/lines/:id/keep-suggestion', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/dashboard', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/overview', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/budget', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/cash', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/investments', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/business', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/download.json', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/download.csv', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/download.pdf', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/reports/download.xlsx', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/workspaces', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/households', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/households/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/households/:id/invitations', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/households/invitations/accept', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/households/:id/invitations/:invitationId/revoke', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.patch('/api/households/:id/members/:userId', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/households/:id/transfer', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.delete('/api/households/:id/members/:userId', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.delete('/api/households/:id', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/ledger/transactions/:id/comments', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/ledger/transactions/:id/comments', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/developer-platform/keys', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/developer-platform/keys', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/developer-platform/keys/:id/revoke', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/developer-platform/webhooks', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/developer-platform/webhooks', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/developer-platform/webhooks/:id/disable', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/v1/ledger/accounts', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/v1/ledger/categories', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.get('/api/v1/ledger/transactions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/v1/ledger/transactions', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
    app.post('/api/v1/ledger/transactions/:id/reverse', () =>
      jsonError('unauthenticated', 'Authentication required', 401),
    );
  }

  app.get('/api/v1/openapi.json', (c) => c.json(publicLedgerOpenApi()));

  app.notFound(() => jsonError('not_found', 'Route not found', 404));

  return app;
}
