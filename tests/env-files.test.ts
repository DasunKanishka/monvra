import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

function isGitignored(path: string): boolean {
  try {
    execFileSync('git', ['check-ignore', '-q', path], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('.env.example lists keys and no values', () => {
  const entries = readFileSync('.env.example', 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  expect(entries.length).toBeGreaterThan(0);

  for (const entry of entries) {
    expect(entry).toMatch(/^[A-Z][A-Z0-9_]*=$/);
  }
});

test('local env files stay gitignored and .env.example does not', () => {
  expect(isGitignored('.env')).toBe(true);
  expect(isGitignored('.env.local')).toBe(true);
  expect(isGitignored('.env.development')).toBe(true);
  expect(isGitignored('.env.example')).toBe(false);
});
