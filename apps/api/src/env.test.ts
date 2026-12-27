import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { parseEnv } from './env.js';

const validSecret = 'a'.repeat(32);

test('rejects missing required environment', () => {
  expect(() => parseEnv({})).toThrow('Invalid environment');
});

test('rejects a missing Better Auth secret', () => {
  expect(() => parseEnv({ MONVRA_ENV: 'development' })).toThrow(
    'Invalid environment',
  );
});

test('rejects a Better Auth secret shorter than 32 characters', () => {
  expect(() =>
    parseEnv({
      MONVRA_ENV: 'development',
      BETTER_AUTH_SECRET: 'too-short',
    }),
  ).toThrow('Invalid environment');
});

test('accepts a valid identity environment', () => {
  expect(
    parseEnv({
      MONVRA_ENV: 'development',
      BETTER_AUTH_SECRET: validSecret,
    }),
  ).toEqual({
    MONVRA_ENV: 'development',
    PORT: 8787,
    BETTER_AUTH_SECRET: validSecret,
  });
  expect(
    parseEnv({
      MONVRA_ENV: 'development',
      DATABASE_URL: 'postgres://monvra:monvra@127.0.0.1:5432/monvra',
      BETTER_AUTH_SECRET: validSecret,
    }).DATABASE_URL,
  ).toBe('postgres://monvra:monvra@127.0.0.1:5432/monvra');
});

test('accepts optional Turnstile keys and rejects a partial pair', () => {
  expect(
    parseEnv({
      MONVRA_ENV: 'development',
      BETTER_AUTH_SECRET: validSecret,
      TURNSTILE_SECRET_KEY: 'secret',
      TURNSTILE_SITE_KEY: 'site',
    }),
  ).toMatchObject({
    TURNSTILE_SECRET_KEY: 'secret',
    TURNSTILE_SITE_KEY: 'site',
  });
  expect(() =>
    parseEnv({
      MONVRA_ENV: 'development',
      BETTER_AUTH_SECRET: validSecret,
      TURNSTILE_SECRET_KEY: 'secret',
    }),
  ).toThrow('Invalid environment');
});

// Production validation rejects placeholder values, so these tests need a
// secret and a database password that look real. They are generated here
// because a committed look-alike is indistinguishable from a leaked one.
const productionSecret = randomBytes(32).toString('hex');
const databasePassword = randomBytes(12).toString('hex');

const production = {
  MONVRA_ENV: 'production',
  DATABASE_URL: `postgres://owner:${databasePassword}@db.example.com:5432/monvra?sslmode=require`,
  BETTER_AUTH_SECRET: productionSecret,
  BETTER_AUTH_URL: 'https://money.example.com',
  MONVRA_OWNER_EMAIL: 'Owner@Example.com',
};

test.each([
  'DATABASE_URL',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  'MONVRA_OWNER_EMAIL',
])('production requires %s', (key) => {
  expect(() => parseEnv({ ...production, [key]: undefined })).toThrow(
    `Invalid environment: ${key}`,
  );
});

test('production accepts verified remote PostgreSQL and normalises the owner email', () => {
  const env = parseEnv(production);
  expect(env.MONVRA_OWNER_EMAIL).toBe('owner@example.com');
  expect(new URL(env.DATABASE_URL!).searchParams.get('sslmode')).toBe(
    'verify-full',
  );
  const privateEnv = parseEnv({
    ...production,
    DATABASE_URL: `postgres://owner:${databasePassword}@db:5432/monvra`,
    MONVRA_PRIVATE_DATABASE: 'true',
  });
  expect(new URL(privateEnv.DATABASE_URL!).searchParams.get('sslmode')).toBe(
    'disable',
  );
});

test.each([
  ['BETTER_AUTH_URL', 'http://money.example.com'],
  ['BETTER_AUTH_URL', 'https://money.example.com/path'],
  ['MONVRA_OWNER_EMAIL', 'not-an-email'],
  ['BETTER_AUTH_SECRET', 'change-me-change-me-change-me-change-me'],
  ['BETTER_AUTH_SECRET', 'a'.repeat(32)],
  ['BETTER_AUTH_SECRET', 'test-only-better-auth-secret-value'],
  ['DATABASE_URL', 'postgres://monvra:monvra@db.example.com/monvra'],
  ['DATABASE_URL', 'postgres://owner:password@db.example.com/monvra'],
  ['DATABASE_URL', `mysql://owner:${databasePassword}@db.example.com/monvra`],
  [
    'DATABASE_URL',
    `postgres://owner:${databasePassword}@db.example.com/monvra?sslmode=disable`,
  ],
  [
    'DATABASE_URL',
    `postgres://owner:${databasePassword}@db.example.com/monvra?sslmode=no-verify`,
  ],
  [
    'DATABASE_URL',
    `postgres://owner:${databasePassword}@db.example.com/monvra?host=db`,
  ],
  [
    'DATABASE_URL',
    `postgres://owner:${databasePassword}@db:5432/monvra?sslmode=disable`,
  ],
])('production rejects unsafe %s without revealing its value', (key, value) => {
  let message = '';
  try {
    parseEnv({ ...production, [key]: value });
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toContain(key);
  expect(message).not.toContain(value);
});

test('private database setting does not disable TLS for a remote host', () => {
  expect(() =>
    parseEnv({
      ...production,
      MONVRA_PRIVATE_DATABASE: 'true',
      DATABASE_URL: `postgres://owner:${databasePassword}@db.example.com/monvra?sslmode=disable`,
    }),
  ).toThrow('DATABASE_URL');
});
