import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import type { FileStore } from './store.js';

function resolveSafePath(root: string, key: string): string {
  const resolved = normalize(join(root, key));
  if (!resolved.startsWith(normalize(root))) {
    throw new Error('Invalid file key');
  }
  return resolved;
}

export function createFilesystemStore(root: string): FileStore {
  return {
    async put(key, contents) {
      const path = resolveSafePath(root, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, contents, 'utf8');
    },
    async get(key) {
      return readFile(resolveSafePath(root, key), 'utf8');
    },
    async delete(key) {
      try {
        await unlink(resolveSafePath(root, key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error;
        }
      }
    },
  };
}
