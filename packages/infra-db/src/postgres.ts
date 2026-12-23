import type { PersistenceHealth, PersistencePort } from '@monvra/domain';
import { applyMigrations, type MigrationClient } from './migrate.js';

type Queryable = {
  query(sql: string, params?: unknown[]): Promise<unknown>;
};

export function createPostgresPersistence(client: Queryable): PersistencePort {
  return {
    async health(): Promise<PersistenceHealth> {
      try {
        await client.query('SELECT 1');
        return 'up';
      } catch {
        return 'down';
      }
    },
  };
}

export function createPostgresMigrationClient(
  client: Queryable,
): MigrationClient {
  return {
    async appliedIds() {
      const result = (await client.query(
        'SELECT id FROM schema_migrations ORDER BY id',
      )) as { rows: Array<{ id: string }> };
      return result.rows.map((row) => row.id);
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    async record(id: string) {
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [
        id,
      ]);
    },
  };
}

export async function migratePostgres(client: Queryable): Promise<void> {
  await applyMigrations(createPostgresMigrationClient(client));
}
