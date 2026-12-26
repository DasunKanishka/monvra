import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BackupError, createBackup } from './backup.js';
import { loadLocalEnvFiles } from './load-env.js';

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
  throw new BackupError('Usage: operations backup');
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
      error instanceof BackupError ? error.message : 'Operation failed',
    );
    process.exitCode = 1;
  });
}
