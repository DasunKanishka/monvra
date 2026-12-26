type Database = {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
};

function parseKey(key: string) {
  const parts = key.split('/');
  const [kind, workspaceId, batchId] = parts;
  if (
    parts.length !== 3 ||
    (kind !== 'imports' && kind !== 'migrations') ||
    !workspaceId ||
    !batchId
  ) {
    throw new Error('Invalid file key');
  }
  return {
    workspaceId,
    batchId,
    table: kind === 'imports' ? 'import_batch' : 'migration_batch',
    column: kind === 'imports' ? 'importBatchId' : 'migrationBatchId',
  };
}

function decode(value: unknown): string {
  if (!(value instanceof Uint8Array)) {
    throw new Error('Invalid temporary file contents');
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(value);
}

export function createPostgresFileStore(database: Database) {
  return {
    async put(key: string, contents: string): Promise<void> {
      const { workspaceId, batchId, table, column } = parseKey(key);
      const bytes = new TextEncoder().encode(contents);
      let hex = '';
      for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
      const result = await database.query(
        `INSERT INTO temporary_files
           (key, "userId", "workspaceId", "${column}", contents, "createdAt")
         SELECT $1, b."userId", b."workspaceId", b.id, decode($4, 'hex'), b."createdAt"
           FROM ${table} b
          WHERE b.id = $2 AND b."workspaceId" = $3 AND b.status = 'preview'
          FOR UPDATE OF b
         ON CONFLICT (key) DO UPDATE SET contents = EXCLUDED.contents
         RETURNING key`,
        [key, batchId, workspaceId, hex],
      );
      if (result.rows.length !== 1) {
        throw new Error('Pending import is unavailable');
      }
    },
    async get(key: string): Promise<string> {
      const { table, column } = parseKey(key);
      const result = await database.query(
        `SELECT f.contents FROM temporary_files f
           JOIN ${table} b ON b.id = f."${column}"
          WHERE f.key = $1 AND b.status = 'preview'
            AND b."createdAt" >= CURRENT_TIMESTAMP - interval '168 hours'`,
        [key],
      );
      if (!result.rows[0]) throw new Error('File not found');
      return decode(result.rows[0].contents);
    },
    async delete(key: string): Promise<void> {
      await database.query('DELETE FROM temporary_files WHERE key = $1', [key]);
    },
  };
}

export async function expirePendingFiles(database: Database): Promise<void> {
  // Each update atomically expires the preview and removes its file via a trigger.
  for (const table of ['import_batch', 'migration_batch']) {
    await database.query(
      `UPDATE ${table} SET status = 'expired'
        WHERE status = 'preview'
          AND "createdAt" < CURRENT_TIMESTAMP - interval '168 hours'`,
    );
  }
  await database.query(
    `DELETE FROM temporary_files f
      WHERE NOT EXISTS (
              SELECT 1 FROM import_batch b
               WHERE b.id = f."importBatchId" AND b.status = 'preview'
            )
        AND NOT EXISTS (
              SELECT 1 FROM migration_batch b
               WHERE b.id = f."migrationBatchId" AND b.status = 'preview'
            )`,
  );
}
