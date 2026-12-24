import type { FileStore } from './store.js';

type R2Like = {
  put(key: string, value: string): Promise<unknown>;
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  delete?(key: string): Promise<unknown>;
};

export function createR2Store(bucket: R2Like): FileStore {
  return {
    async put(key, contents) {
      await bucket.put(key, contents);
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) {
        throw new Error('File not found');
      }
      return object.text();
    },
    async delete(key) {
      await bucket.delete?.(key);
    },
  };
}
