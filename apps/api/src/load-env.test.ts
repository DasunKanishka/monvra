import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadLocalEnvFiles } from './load-env.js';

function tempEnvDir(): string {
  return mkdtempSync(join(tmpdir(), 'monvra-env-'));
}

test('loads .env.development and lets .env.local override it', () => {
  const directory = tempEnvDir();
  writeFileSync(
    join(directory, '.env.development'),
    'MONVRA_ENV=development\nPORT=8787\n',
  );
  writeFileSync(join(directory, '.env.local'), 'PORT=8790\n');

  const env: Record<string, string | undefined> = {};
  loadLocalEnvFiles(directory, env);

  expect(env).toEqual({
    MONVRA_ENV: 'development',
    PORT: '8790',
  });
});

test('does not load values from .env.example', () => {
  const directory = tempEnvDir();
  writeFileSync(
    join(directory, '.env.example'),
    'MONVRA_ENV=development\nDATABASE_URL=postgres://example\n',
  );

  const env: Record<string, string | undefined> = {};
  loadLocalEnvFiles(directory, env);

  expect(env).toEqual({});
});

test('keeps values already present in the process environment', () => {
  const directory = tempEnvDir();
  writeFileSync(join(directory, '.env.local'), 'PORT=8790\n');

  const env: Record<string, string | undefined> = { PORT: '8787' };
  loadLocalEnvFiles(directory, env);

  expect(env.PORT).toBe('8787');
});

test('skips missing local env files and empty values', () => {
  const directory = tempEnvDir();
  writeFileSync(
    join(directory, '.env.development'),
    'MONVRA_ENV=\nPORT=8787\n',
  );

  const env: Record<string, string | undefined> = {};
  loadLocalEnvFiles(directory, env);

  expect(env).toEqual({ PORT: '8787' });
});
