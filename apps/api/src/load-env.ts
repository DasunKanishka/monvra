import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const LOCAL_ENV_FILES = ['.env.development', '.env.local'] as const;

export function loadLocalEnvFiles(
  directory: string,
  env: Record<string, string | undefined>,
): void {
  if (env.MONVRA_ENV === 'production') return;
  const lockedKeys = new Set(
    Object.keys(env).filter((key) => env[key] !== undefined),
  );

  for (const fileName of LOCAL_ENV_FILES) {
    const path = join(directory, fileName);
    if (!existsSync(path)) {
      continue;
    }

    const parsed = parseEnv(readFileSync(path, 'utf8'));
    for (const [key, value] of Object.entries(parsed)) {
      if (lockedKeys.has(key) || value === undefined || value.length === 0) {
        continue;
      }
      env[key] = value;
    }
  }
}
