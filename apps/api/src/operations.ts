import { realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BackupError, createBackup } from './backup.js';
import { createBackupStorage, StorageError } from './backup-storage.js';
import { loadLocalEnvFiles } from './load-env.js';
import { restoreBackup } from './restore.js';

export async function runOperations(
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const [command, ...rest] = args;
  if (command === 'backup' && rest.length === 0) {
    const result = await createBackup(env);
    console.info(
      JSON.stringify({
        status: 'verified',
        backup: result.name,
        size: result.size,
      }),
    );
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
    'Usage: operations backup | operations restore --file <encrypted-file> | operations restore --backup <stored-name>',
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
