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
