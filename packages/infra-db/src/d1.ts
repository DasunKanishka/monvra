import type { PersistenceHealth, PersistencePort } from '@monvra/domain';

type D1Like = {
  prepare(sql: string): {
    first(): Promise<unknown>;
  };
};

export function createD1Persistence(database: D1Like): PersistencePort {
  return {
    async health(): Promise<PersistenceHealth> {
      try {
        await database.prepare('SELECT 1').first();
        return 'up';
      } catch {
        return 'down';
      }
    },
  };
}
