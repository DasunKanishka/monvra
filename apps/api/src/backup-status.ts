import pg from 'pg';
type Database = {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
};

export type BackupStatus = {
  warning: boolean;
  state: 'healthy' | 'failed' | 'overdue';
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
};

function iso(value: unknown): string | null {
  if (!value) return null;
  return new Date(value as string | Date).toISOString();
}

export async function readBackupStatus(
  database: Database,
  now = new Date(),
): Promise<BackupStatus> {
  const result = await database.query(
    'SELECT "lastAttemptAt", "lastOutcome", "lastSuccessAt" FROM backup_status WHERE id = 1',
  );
  const row = result.rows[0];
  const lastAttemptAt = iso(row?.lastAttemptAt);
  const lastSuccessAt = iso(row?.lastSuccessAt);
  let state: BackupStatus['state'] = 'healthy';
  if (row?.lastOutcome === 'failure') state = 'failed';
  else if (
    !lastSuccessAt ||
    now.getTime() - new Date(lastSuccessAt).getTime() > 36 * 60 * 60 * 1000
  ) {
    state = 'overdue';
  }
  return {
    warning: state !== 'healthy',
    state,
    lastAttemptAt,
    lastSuccessAt,
  };
}

export async function recordBackupOutcome(
  databaseUrl: string,
  outcome: 'success' | 'failure',
): Promise<void> {
  let client: pg.Client | undefined;
  try {
    client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    const table = await client.query<{ name: string | null }>(
      "SELECT to_regclass('backup_status') AS name",
    );
    // A pre-upgrade backup can run before this table exists.
    if (!table.rows[0]?.name) return;
    await client.query(
      `INSERT INTO backup_status (id, "lastAttemptAt", "lastOutcome", "lastSuccessAt")
       VALUES (1, CURRENT_TIMESTAMP, $1,
               CASE WHEN $1 = 'success' THEN CURRENT_TIMESTAMP ELSE NULL END)
       ON CONFLICT (id) DO UPDATE SET
         "lastAttemptAt" = EXCLUDED."lastAttemptAt",
         "lastOutcome" = EXCLUDED."lastOutcome",
         "lastSuccessAt" = COALESCE(
           EXCLUDED."lastSuccessAt", backup_status."lastSuccessAt"
         )`,
      [outcome],
    );
  } catch {
    console.error('Could not record backup status');
  } finally {
    await client?.end().catch(() => undefined);
  }
}
