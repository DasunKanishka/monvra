import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api';
import { captcha, twoFactor } from 'better-auth/plugins';
import type { Pool } from 'pg';
import { jsonError } from './errors.js';
import { logInfo, redactLogText } from './log.js';

type CreateAuthOptions = {
  database?: Pool | undefined;
  secret?: string | undefined;
  baseURL?: string | undefined;
  secureCookies?: boolean | undefined;
  rateLimit?: boolean | undefined;
  turnstileSecret?: string | undefined;
  production?: boolean | undefined;
  ownerEmail?: string | undefined;
};

const passkeyManagementPaths = new Set([
  '/passkey/generate-register-options',
  '/passkey/verify-registration',
  '/passkey/list-user-passkeys',
  '/passkey/delete-passkey',
  '/passkey/update-passkey',
]);

const secondFactorPaths = new Set([
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
]);

const trustedOrigins = [
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
  'http://127.0.0.1:8787',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:8787',
];

export type MonvraAuth = {
  handler: (request: Request) => Promise<Response>;
  api: {
    getSession: (input: { headers: Headers }) => Promise<{
      user: {
        id: string;
        email?: string | null;
        name?: string | null;
        twoFactorEnabled?: boolean | null;
        locale?: string | null;
        timeZone?: string | null;
        primaryCurrency?: string | null;
      };
      session: { id: string; twoFactorVerified?: boolean | null };
    } | null>;
    listSessions: (input: { headers: Headers }) => Promise<
      Array<{
        id: string;
        createdAt: Date;
        expiresAt: Date;
        userAgent?: string | null;
        token: string;
      }>
    >;
    revokeSession: (input: {
      body: { token: string };
      headers: Headers;
    }) => Promise<unknown>;
  };
};

export function createAuth({
  database,
  secret,
  baseURL,
  secureCookies,
  rateLimit = true,
  turnstileSecret,
  production = false,
  ownerEmail,
}: CreateAuthOptions): MonvraAuth {
  const publicUrl = production && baseURL ? new URL(baseURL) : null;
  if (production && (!publicUrl || publicUrl.protocol !== 'https:')) {
    throw new Error('Invalid environment: BETTER_AUTH_URL');
  }
  const owner = ownerEmail?.trim().toLowerCase();
  const isOwner = (email: unknown) =>
    Boolean(owner) &&
    typeof email === 'string' &&
    email.trim().toLowerCase() === owner;
  const auth = betterAuth({
    appName: 'Monvra',
    database,
    secret,
    baseURL,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      deleteUser: {
        enabled: true,
      },
      additionalFields: {
        locale: {
          type: 'string',
          required: true,
          defaultValue: 'en',
          input: false,
        },
        timeZone: {
          type: 'string',
          required: true,
          defaultValue: 'Asia/Colombo',
          input: true,
        },
        primaryCurrency: {
          type: 'string',
          required: true,
          defaultValue: 'LKR',
          input: true,
        },
      },
    },
    session: {
      additionalFields: {
        // Source: https://better-auth.com/docs/concepts/database#extending-core-schema
        twoFactorVerified: {
          type: 'boolean',
          required: true,
          defaultValue: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!production) return;
            // The unique email constraint serialises concurrent owner sign-ups.
            if (!database || !isOwner(user.email)) {
              throw new APIError('FORBIDDEN', {
                message: 'Registration is unavailable in this private pilot',
              });
            }
            const existing = await database.query(
              'SELECT 1 FROM "user" LIMIT 1',
            );
            if (existing.rowCount) {
              throw new APIError('FORBIDDEN', {
                message: 'Registration is unavailable in this private pilot',
              });
            }
            return { data: { ...user, email: owner! } };
          },
        },
        update: {
          before: async (user) => {
            if (
              production &&
              'email' in user &&
              user.email !== undefined &&
              !isOwner(user.email)
            ) {
              throw new APIError('FORBIDDEN', {
                message: 'Changing the owner email is unavailable',
              });
            }
          },
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            if (production) {
              // Registration creates its session in the same transaction as the user.
              const user = context
                ? await context.context.internalAdapter.findUserById(
                    session.userId,
                  )
                : (
                    await database?.query<{ email: string }>(
                      'SELECT email FROM "user" WHERE id = $1',
                      [session.userId],
                    )
                  )?.rows[0];
              if (!isOwner(user?.email)) {
                throw new APIError('FORBIDDEN', {
                  message: 'This private pilot is limited to its owner',
                });
              }
            }
            return {
              data: {
                ...session,
                twoFactorVerified: false,
              },
            };
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const deletingUser = ctx.path === '/delete-user';
        if (!deletingUser && !passkeyManagementPaths.has(ctx.path)) {
          return;
        }
        const session = await getSessionFromCtx(ctx);
        if (!session) {
          throw new APIError('UNAUTHORIZED', {
            message: 'Authentication required',
          });
        }
        if (
          !session.user.twoFactorEnabled ||
          session.session.twoFactorVerified !== true
        ) {
          throw new APIError('FORBIDDEN', {
            message: 'Authenticator enrollment and verification are required',
          });
        }
        if (deletingUser) {
          const password =
            ctx.body &&
            typeof ctx.body === 'object' &&
            'password' in ctx.body &&
            typeof ctx.body.password === 'string'
              ? ctx.body.password
              : '';
          if (!password) {
            throw new APIError('BAD_REQUEST', {
              message: 'Password confirmation is required',
            });
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (
          !secondFactorPaths.has(ctx.path) ||
          isAPIError(ctx.context.returned)
        ) {
          return;
        }
        const current =
          ctx.context.newSession ?? (await getSessionFromCtx(ctx));
        const sessionId = current?.session.id;
        if (!sessionId) {
          return;
        }
        await ctx.context.adapter.update({
          model: 'session',
          where: [{ field: 'id', value: sessionId }],
          update: { twoFactorVerified: true },
        });
      }),
    },
    rateLimit: {
      enabled: rateLimit,
      storage: 'database',
    },
    telemetry: {
      enabled: false,
    },
    logger: {
      level: 'warn',
      log: (level, message, ...args) => {
        const details = args
          .map((value) =>
            typeof value === 'string' ? redactLogText(value) : '[detail]',
          )
          .join(' ');
        logInfo('auth', {
          level,
          message: redactLogText(message),
          details: details ? redactLogText(details) : undefined,
        });
      },
    },
    advanced: {
      // Source: https://better-auth.com/docs/reference/options#advanced
      // Docker dogfood sets NODE_ENV=production while serving HTTP locally.
      useSecureCookies: Boolean(secureCookies),
      ipAddress: {
        ipAddressHeaders: ['x-monvra-client-ip'],
      },
    },
    trustedOrigins: publicUrl ? [publicUrl.origin] : trustedOrigins,
    plugins: [
      twoFactor({ issuer: 'Monvra' }),
      // Source: https://better-auth.com/docs/plugins/passkey
      passkey({
        // Chrome rejects WebAuthn on IP hosts, including 127.0.0.1.
        rpID: publicUrl ? publicUrl.hostname : 'localhost',
        rpName: 'Monvra',
        origin: publicUrl
          ? [publicUrl.origin]
          : [
              'http://localhost:5173',
              'http://localhost:4173',
              'http://localhost:8787',
            ],
      }),
      // Source: https://better-auth.com/docs/plugins/captcha
      ...(turnstileSecret
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: turnstileSecret,
            }),
          ]
        : []),
    ],
  }) as unknown as MonvraAuth;
  if (!publicUrl) return auth;
  const getSession: MonvraAuth['api']['getSession'] = async (input) => {
    const session = await auth.api.getSession(input);
    return session && isOwner(session.user.email) ? session : null;
  };
  return {
    api: {
      getSession,
      listSessions: (input) => auth.api.listSessions(input),
      revokeSession: (input) => auth.api.revokeSession(input),
    },
    handler: async (request: Request) => {
      const origin = request.headers.get('origin');
      if (
        !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
        origin !== null &&
        origin !== publicUrl.origin
      ) {
        return jsonError(
          'invalid_origin',
          'Request origin is not allowed',
          403,
        );
      }
      if (request.headers.has('cookie')) {
        const session = await auth.api.getSession({ headers: request.headers });
        if (session && !isOwner(session.user.email)) {
          return jsonError(
            'forbidden',
            'This private pilot is limited to its owner',
            403,
          );
        }
      }
      return auth.handler(request);
    },
  };
}
