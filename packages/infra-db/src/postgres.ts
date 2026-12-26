import type { PersistenceHealth, PersistencePort } from '@monvra/domain';
import {
  applyMigrations,
  POSTGRES_MIGRATIONS,
  type MigrationClient,
} from './migrate.js';

type Queryable = {
  query(sql: string, params?: unknown[]): Promise<unknown>;
};

type Connection = Queryable & {
  release(destroy?: boolean | Error): void;
};

type PoolLike = Queryable & {
  connect(): Promise<Connection>;
  totalCount: number;
};

function isPool(client: Queryable): client is PoolLike {
  return (
    'connect' in client &&
    typeof client.connect === 'function' &&
    'totalCount' in client
  );
}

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

function basicMigrationClient(client: Queryable): MigrationClient {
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

export function createPostgresMigrationClient(
  client: Queryable,
): MigrationClient {
  return {
    ...basicMigrationClient(client),
    async transaction(work) {
      const connection = isPool(client) ? await client.connect() : null;
      const target = connection ?? client;
      let destroy = false;
      try {
        await target.query('BEGIN');
        try {
          await work(basicMigrationClient(target));
          await target.query('COMMIT');
        } catch (error) {
          try {
            await target.query('ROLLBACK');
          } catch {
            destroy = true;
          }
          throw error;
        }
      } finally {
        connection?.release(destroy);
      }
    },
  };
}

const POSTGRES_MIGRATION_LOCK = 8605005;

export async function migratePostgres(client: Queryable): Promise<void> {
  const connection = isPool(client) ? await client.connect() : null;
  const target = connection ?? client;
  let destroy = false;
  try {
    await target.query('SELECT pg_advisory_lock($1)', [
      POSTGRES_MIGRATION_LOCK,
    ]);
    let failed = false;
    try {
      await applyMigrations(createPostgresMigrationClient(target));
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      await target
        .query('SELECT pg_advisory_unlock($1)', [POSTGRES_MIGRATION_LOCK])
        .catch((error: unknown) => {
          destroy = true;
          if (!failed) throw error;
        });
    }
  } finally {
    connection?.release(destroy);
  }
}

export async function pendingPostgresMigrations(
  client: Queryable,
): Promise<string[]> {
  const table = (await client.query(
    "SELECT to_regclass('schema_migrations') AS name",
  )) as { rows: Array<{ name: string | null }> };
  if (!table.rows[0]?.name) {
    return POSTGRES_MIGRATIONS.map((migration) => migration.id);
  }
  const applied = new Set(await basicMigrationClient(client).appliedIds());
  return POSTGRES_MIGRATIONS.filter(
    (migration) => !applied.has(migration.id),
  ).map((migration) => migration.id);
}
