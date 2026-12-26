import { lstat, readFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

type Database = {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
};

export function localFilesDirectory(env: NodeJS.ProcessEnv): string {
  return (
    env.MONVRA_FILES_DIR ??
    fileURLToPath(new URL('../../../data', import.meta.url))
  );
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function safePath(root: string, key: string): Promise<string | null> {
  const parts = key.split('/');
  if (
    parts.length !== 3 ||
    !['imports', 'migrations'].includes(parts[0]!) ||
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        part.includes('\\') ||
        part.includes('\0'),
    )
  ) {
    throw new Error('Invalid temporary file path');
  }
  let path = resolve(root);
  try {
    for (let index = 0; index < parts.length; index++) {
      path = join(path, parts[index]!);
      const info = await lstat(path);
      if (
        info.isSymbolicLink() ||
        (index < parts.length - 1 ? !info.isDirectory() : !info.isFile())
      ) {
        throw new Error('Invalid temporary file path');
      }
    }
    return path;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

type Batch = {
  id: string;
  userId: string;
  workspaceId: string;
  status: string;
  createdAt: Date;
};

// The caller supplies a dedicated connection so verification and copying share a transaction.
export async function copyLegacyFiles(
  client: Pick<pg.Client, 'query'>,
  root: string,
): Promise<Array<{ key: string; contents: Buffer }>> {
  const copied: Array<{ key: string; contents: Buffer }> = [];
  await client.query('BEGIN');
  try {
    for (const [kind, table, column] of [
      ['imports', 'import_batch', 'importBatchId'],
      ['migrations', 'migration_batch', 'migrationBatchId'],
    ] as const) {
      try {
        await lstat(join(resolve(root), kind));
      } catch (error) {
        if (missing(error)) continue;
        throw error;
      }
      const batches = await client.query<Batch>(
        `SELECT id, "userId", "workspaceId", status, "createdAt"
           FROM ${table}
          WHERE "workspaceId" IS NOT NULL
          ORDER BY id`,
      );
      for (const batch of batches.rows) {
        const key = `${kind}/${batch.workspaceId}/${batch.id}`;
        const path = await safePath(root, key);
        if (!path) continue;
        const locked = await client.query<Batch>(
          `SELECT id, "userId", "workspaceId", status, "createdAt"
             FROM ${table} WHERE id = $1 FOR UPDATE`,
          [batch.id],
        );
        const current = locked.rows[0];
        if (!current) continue;
        const contents = await readFile(path);
        if (current.status === 'preview') {
          await client.query(
            `INSERT INTO temporary_files
               (key, "userId", "workspaceId", "${column}", contents, "createdAt")
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (key) DO NOTHING`,
            [
              key,
              current.userId,
              current.workspaceId,
              current.id,
              contents,
              current.createdAt,
            ],
          );
          const stored = await client.query<{ contents: Buffer }>(
            'SELECT contents FROM temporary_files WHERE key = $1',
            [key],
          );
          if (!stored.rows[0]?.contents.equals(contents)) {
            throw new Error('Temporary file copy verification failed');
          }
        }
        copied.push({ key, contents });
      }
    }
    await client.query('COMMIT');
    return copied;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export async function removeCopiedLegacyFiles(
  database: Database,
  root: string,
  copied: Array<{ key: string; contents: Buffer }>,
): Promise<void> {
  for (const file of copied) {
    const stored = await database.query(
      'SELECT contents FROM temporary_files WHERE key = $1',
      [file.key],
    );
    const contents = stored.rows[0]?.contents;
    if (contents !== undefined) {
      if (
        !(contents instanceof Uint8Array) ||
        !Buffer.from(contents).equals(file.contents)
      ) {
        throw new Error('Temporary file copy verification failed');
      }
    } else {
      const [kind, , id] = file.key.split('/');
      const table = kind === 'imports' ? 'import_batch' : 'migration_batch';
      const batch = await database.query(
        `SELECT status FROM ${table} WHERE id = $1`,
        [id],
      );
      if (batch.rows[0]?.status === 'preview') {
        throw new Error('Temporary file copy verification failed');
      }
    }
    const path = await safePath(root, file.key);
    if (!path) continue;
    if (!(await readFile(path)).equals(file.contents)) {
      throw new Error('Temporary file changed during transfer');
    }
    await unlink(path);
  }
}

export async function removeExpiredLocalFiles(
  database: Database,
  root: string,
): Promise<void> {
  const expired = await database.query(
    `SELECT 'imports/' || "workspaceId" || '/' || id AS key
       FROM import_batch WHERE status = 'expired' AND "workspaceId" IS NOT NULL
     UNION ALL
     SELECT 'migrations/' || "workspaceId" || '/' || id AS key
       FROM migration_batch WHERE status = 'expired'`,
  );
  for (const row of expired.rows) {
    const path = await safePath(root, String(row.key));
    if (path) {
      try {
        await unlink(path);
      } catch (error) {
        if (!missing(error)) throw error;
      }
    }
  }
}
