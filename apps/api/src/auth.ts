import { betterAuth } from 'better-auth';
import { twoFactor } from 'better-auth/plugins';
import type { Pool } from 'pg';
import { logInfo, redactLogText } from './log.js';

type CreateAuthOptions = {
  database?: Pool | undefined;
  secret?: string | undefined;
  baseURL?: string | undefined;
  secureCookies?: boolean | undefined;
  rateLimit?: boolean | undefined;
};

export function createAuth({
  database,
  secret,
  baseURL,
  secureCookies,
  rateLimit = true,
}: CreateAuthOptions) {
  return betterAuth({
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
    },
    trustedOrigins: [
      'http://127.0.0.1:5173',
      'http://127.0.0.1:4173',
      'http://127.0.0.1:8787',
    ],
    plugins: [twoFactor({ issuer: 'Monvra' })],
  });
}
