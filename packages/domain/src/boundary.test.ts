import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const forbidden = [
  'cloudflare:',
  '@cloudflare/',
  'hono',
  'react',
  'drizzle-orm/d1',
  'exceljs',
  'fflate',
  'sql.js',
  'better-sqlite3',
  'node:sqlite',
];

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return listSourceFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

test('domain sources do not import host-specific modules', () => {
  const files = listSourceFiles(new URL('.', import.meta.url).pathname);

  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const token of forbidden) {
      expect(source.includes(token), `${file} imports ${token}`).toBe(false);
    }
  }
});
