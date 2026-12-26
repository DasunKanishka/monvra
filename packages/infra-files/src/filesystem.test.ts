import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createFilesystemStore } from './filesystem.js';

test('writes and reads a local file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'monvra-files-'));
  const store = createFilesystemStore(root);

  await store.put('imports/statement.csv', 'date,amount\n');

  expect(await store.get('imports/statement.csv')).toBe('date,amount\n');
  expect(await readFile(join(root, 'imports/statement.csv'), 'utf8')).toBe(
    'date,amount\n',
  );

  await store.delete('imports/statement.csv');
  await expect(store.get('imports/statement.csv')).rejects.toThrow();
});
