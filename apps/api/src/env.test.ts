import { expect, test } from 'vitest';
import { parseEnv } from './env.js';

test('rejects missing required environment', () => {
  expect(() => parseEnv({})).toThrow('Invalid environment');
});

test('accepts a valid foundation environment', () => {
  expect(parseEnv({ MONVRA_ENV: 'development' })).toEqual({
    MONVRA_ENV: 'development',
    PORT: 8787,
  });
  expect(
    parseEnv({
      MONVRA_ENV: 'development',
      DATABASE_URL: 'postgres://monvra:monvra@127.0.0.1:5432/monvra',
    }).DATABASE_URL,
  ).toBe('postgres://monvra:monvra@127.0.0.1:5432/monvra');
});
