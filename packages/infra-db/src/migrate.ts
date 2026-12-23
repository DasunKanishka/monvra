export type Migration = {
  id: string;
  sql: string;
};

export const FOUNDATION_MIGRATIONS: Migration[] = [
  {
    id: '0001_foundation',
    sql: `CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,
  },
];

export type MigrationClient = {
  appliedIds(): Promise<string[]>;
  exec(sql: string): Promise<void>;
  record(id: string): Promise<void>;
};

export async function applyMigrations(
  client: MigrationClient,
  migrations: Migration[] = FOUNDATION_MIGRATIONS,
): Promise<void> {
  const bootstrap = FOUNDATION_MIGRATIONS[0];
  if (bootstrap) {
    await client.exec(bootstrap.sql);
  }

  const applied = new Set(await client.appliedIds());

  for (const migration of migrations) {
    if (applied.has(migration.id)) {
      continue;
    }
    if (migration.id !== bootstrap?.id) {
      await client.exec(migration.sql);
    }
    await client.record(migration.id);
  }
}
