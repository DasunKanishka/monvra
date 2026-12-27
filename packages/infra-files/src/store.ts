export type FileStore = {
  put(key: string, contents: string): Promise<void>;
  get(key: string): Promise<string>;
  delete(key: string): Promise<void>;
  cleanupExpired?(): Promise<void>;
};
