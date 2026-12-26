import { realpathSync } from 'node:fs';
import pg from 'pg';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  expirePendingFiles,
  migratePostgres,
  pendingPostgresMigrations,
  POSTGRES_MIGRATIONS,
} from '@monvra/infra-db';
import {
  BACKUP_NAME,
  BackupError,
  createBackup,
  operatorDatabaseUrl,
  verifyBackupFile,
  withBackupLock,
  type BackupResult,
} from './backup.js';
import { createBackupStorage, StorageError } from './backup-storage.js';
import { readBackupStatus, recordBackupOutcome } from './backup-status.js';
import {
  copyLegacyFiles,
  localFilesDirectory,
  removeCopiedLegacyFiles,
} from './legacy-files.js';
import { loadLocalEnvFiles } from './load-env.js';
import { restoreBackup } from './restore.js';

function backupDate(timestamp: string): Date {
  return new Date(
    `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}T` +
      `${timestamp.slice(9, 11)}:${timestamp.slice(11, 13)}:${timestamp.slice(13, 15)}.${timestamp.slice(15, 18)}Z`,
  );
}

function isoWeek(date: Date): string {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const start = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - start) / 86400000 + 1) / 7);
  return `${day.getUTCFullYear()}-${week}`;
}

export function retainedBackups(names: string[]): string[] {
  const entries = names
    .flatMap((name) => {
      const match = BACKUP_NAME.exec(name);
      if (!match) return [];
      const date = backupDate(match[2]!);
      return Number.isNaN(date.getTime())
        ? []
        : [{ name, kind: match[1]!, timestamp: match[2]!, date }];
    })
    .sort(
      (a, b) =>
        b.timestamp.localeCompare(a.timestamp) || b.name.localeCompare(a.name),
    );
  const keep = new Set<string>();
  const daily = entries.filter((entry) => entry.kind === 'daily');
  const select = (
    list: typeof entries,
    count: number,
    group: (entry: (typeof entries)[number]) => string,
  ) => {
    const groups = new Set<string>();
    for (const entry of list) {
      const key = group(entry);
      if (groups.has(key)) continue;
      if (groups.size >= count) break;
      groups.add(key);
      keep.add(entry.name);
    }
  };
  select(daily, 7, (entry) => entry.timestamp.slice(0, 8));
  select(daily, 4, (entry) => isoWeek(entry.date));
  select(
    entries.filter((entry) => entry.kind === 'pre-upgrade'),
    3,
    (entry) => entry.name,
  );
  return [...keep];
}

async function applyRetention(
  env: NodeJS.ProcessEnv,
  created: BackupResult,
): Promise<void> {
  const storage = createBackupStorage(env);
  const directory = await mkdtemp(join(tmpdir(), 'monvra-retention-'));
  try {
    const path = join(directory, 'backup.mvbackup');
    await storage.read(created.name, path);
    await verifyBackupFile(path, env.MONVRA_BACKUP_KEY!);
    const names = (await storage.list()).map((item) => item.name);
    const keep = new Set(retainedBackups(names));
    keep.add(created.name);
    for (const name of names) {
      if (BACKUP_NAME.test(name) && !keep.has(name)) {
        await storage.delete(name);
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function runScheduledBackup(
  env: NodeJS.ProcessEnv,
  now = new Date(),
): Promise<BackupResult | null> {
  return withBackupLock(env, async (client) => {
    const temporary = await client.query<{ name: string | null }>(
      "SELECT to_regclass('temporary_files') AS name",
    );
    if (temporary.rows[0]?.name) {
      await expirePendingFiles(client);
    }
    const today = now.toISOString().slice(0, 10).replaceAll('-', '');
    const files = await createBackupStorage(env).list();
    const exists = files.some((file) => {
      const match = BACKUP_NAME.exec(file.name);
      return match?.[1] === 'daily' && match[2]!.slice(0, 8) >= today;
    });
    if (exists) return null;
    const result = await createBackup(env, { now, locked: true });
    await applyRetention(env, result);
    return result;
  });
}

export function upgradeDatabase(
  env: NodeJS.ProcessEnv,
): Promise<{ migrated: number; backup: string | null }> {
  return withBackupLock(env, async (client) => {
    const pending = await pendingPostgresMigrations(client);
    const table = await client.query<{ name: string | null }>(
      "SELECT to_regclass('schema_migrations') AS name",
    );
    if (table.rows[0]?.name) {
      const applied = await client.query<{ id: string }>(
        'SELECT id FROM schema_migrations ORDER BY id',
      );
      if (
        applied.rows.some(
          (row, index) => row.id !== POSTGRES_MIGRATIONS[index]?.id,
        )
      ) {
        throw new BackupError(
          'Database schema is incompatible with this version',
        );
      }
    }
    if (pending.length === 0) {
      await transferLegacyFiles(env, client);
      return { migrated: 0, backup: null };
    }

    const existing = await client.query<{ occupied: boolean }>(`
      SELECT EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      ) AS occupied
    `);
    let backup: BackupResult | null = null;
    if (existing.rows[0]?.occupied !== false) {
      backup = await createBackup(env, {
        kind: 'pre-upgrade',
        locked: true,
      });
    }
    await migratePostgres(client);
    if (backup) {
      await recordBackupOutcome(operatorDatabaseUrl(env), 'success');
      await applyRetention(env, backup);
    }
    const transferred = await transferLegacyFiles(env, client);
    return {
      migrated: pending.length,
      backup: transferred ?? backup?.name ?? null,
    };
  });
}

async function transferLegacyFiles(
  env: NodeJS.ProcessEnv,
  client: pg.Client,
): Promise<string | null> {
  if (env.MONVRA_ENV !== 'production') return null;
  const root = localFilesDirectory(env);
  try {
    const copied = await copyLegacyFiles(client, root);
    if (copied.length === 0) return null;
    // Preserve the transferred files in a database backup before removing originals.
    const backup = await createBackup(env, {
      kind: 'pre-upgrade',
      locked: true,
    });
    await removeCopiedLegacyFiles(client, root, copied);
    await applyRetention(env, backup);
    return backup.name;
  } catch (error) {
    if (error instanceof BackupError || error instanceof StorageError) {
      throw error;
    }
    throw new BackupError(
      'Could not transfer local pending files to PostgreSQL. Check the file storage and retry the upgrade.',
    );
  }
}

async function schedule(env: NodeJS.ProcessEnv): Promise<void> {
  let stopping = false;
  let wake: (() => void) | undefined;
  const stop = () => {
    stopping = true;
    wake?.();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    while (!stopping) {
      let delay = 60 * 60 * 1000;
      try {
        const result = await runScheduledBackup(env);
        if (result) {
          console.info(
            JSON.stringify({ status: 'verified', backup: result.name }),
          );
        }
      } catch (error) {
        delay = 5 * 60 * 1000;
        console.error(
          error instanceof BackupError || error instanceof StorageError
            ? error.message
            : 'Scheduled backup failed',
        );
      }
      if (stopping) break;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  } finally {
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
  }
}

export async function runOperations(
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const [command, ...rest] = args;
  if (
    command === 'backup' &&
    (rest.length === 0 || (rest.length === 1 && rest[0] === '--if-due'))
  ) {
    const result =
      rest.length === 1
        ? await runScheduledBackup(env)
        : await withBackupLock(env, async () => {
            const created = await createBackup(env, { locked: true });
            await applyRetention(env, created);
            return created;
          });
    console.info(
      JSON.stringify(
        result
          ? { status: 'verified', backup: result.name, size: result.size }
          : { status: 'not-due' },
      ),
    );
    return;
  }
  if (command === 'upgrade' && rest.length === 0) {
    const result = await upgradeDatabase(env);
    console.info(JSON.stringify({ status: 'upgraded', ...result }));
    return;
  }
  if (command === 'status' && rest.length === 0) {
    const client = new pg.Client({
      connectionString: operatorDatabaseUrl(env),
    });
    try {
      await client.connect();
      console.info(JSON.stringify(await readBackupStatus(client)));
    } finally {
      await client.end().catch(() => undefined);
    }
    return;
  }
  if (command === 'schedule' && rest.length === 0) {
    await schedule(env);
    return;
  }
  if (command === 'restore' && rest.length === 2 && rest[0] === '--file') {
    const result = await restoreBackup(env, rest[1]!);
    console.info(JSON.stringify({ status: 'restored', tables: result.tables }));
    return;
  }
  if (command === 'restore' && rest.length === 2 && rest[0] === '--backup') {
    const directory = await mkdtemp(join(tmpdir(), 'monvra-download-'));
    try {
      const path = join(directory, 'backup.mvbackup');
      await createBackupStorage(env).read(rest[1]!, path);
      const result = await restoreBackup(env, path);
      console.info(
        JSON.stringify({ status: 'restored', tables: result.tables }),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    return;
  }
  throw new BackupError(
    'Usage: operations backup [--if-due] | operations schedule | operations upgrade | operations status | operations restore --file <encrypted-file> | operations restore --backup <stored-name>',
  );
}

function invokedDirectly(): boolean {
  try {
    return (
      Boolean(process.argv[1]) &&
      realpathSync(process.argv[1]!) ===
        realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  loadLocalEnvFiles(
    fileURLToPath(new URL('../../..', import.meta.url)),
    process.env,
  );
  runOperations(process.argv.slice(2), process.env).catch((error: unknown) => {
    console.error(
      error instanceof BackupError || error instanceof StorageError
        ? error.message
        : 'Operation failed',
    );
    process.exitCode = 1;
  });
}
