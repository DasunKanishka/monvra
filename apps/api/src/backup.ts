import { spawn } from 'node:child_process';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  rm,
  type FileHandle,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import * as z from 'zod';
import { createBackupStorage } from './backup-storage.js';
import { recordBackupOutcome } from './backup-status.js';
import { productionDatabaseUrl } from './env.js';

const MAGIC = Buffer.from('MONVRABK');
const VERSION = 1;
const PREFIX_LENGTH = 13;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const DEFAULT_CAP = 5 * 1024 ** 3;

export const BACKUP_NAME =
  /^monvra-(daily|pre-upgrade)-(\d{8}T\d{9}Z)-[0-9a-f-]{36}\.mvbackup$/;

export class BackupError extends Error {}

const metadataSchema = z.object({
  migrations: z.array(z.string()),
  createdAt: z.string(),
});
export type BackupMetadata = z.infer<typeof metadataSchema>;

export function parseBackupKey(
  value: string | undefined,
  authSecret?: string,
): Buffer {
  let key: Buffer | null = null;
  if (value && /^[0-9a-f]{64}$/i.test(value)) {
    key = Buffer.from(value, 'hex');
  } else if (value && /^[A-Za-z0-9+/]{43}=$/.test(value)) {
    const decoded = Buffer.from(value, 'base64');
    if (decoded.length === 32 && decoded.toString('base64') === value) {
      key = decoded;
    }
  }
  if (!key || (authSecret && value === authSecret)) {
    throw new BackupError(
      'Invalid environment: MONVRA_BACKUP_KEY must be a separate 32-byte key encoded as base64 or hexadecimal',
    );
  }
  return key;
}

export function operatorDatabaseUrl(
  env: NodeJS.ProcessEnv,
  name = 'DATABASE_URL',
): string {
  const value = env[name];
  if (!value) throw new BackupError(`Invalid environment: ${name}`);
  if (env.MONVRA_ENV === 'production') {
    const parsed = productionDatabaseUrl(
      value,
      env.MONVRA_PRIVATE_DATABASE === 'true',
    );
    if (!parsed) throw new BackupError(`Invalid environment: ${name}`);
    return parsed;
  }
  try {
    const url = new URL(value);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.pathname.length < 2
    ) {
      throw new Error();
    }
    return value;
  } catch {
    throw new BackupError(`Invalid environment: ${name}`);
  }
}

export function postgresToolEnvironment(
  databaseUrl: string,
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  const result: NodeJS.ProcessEnv = {};
  for (const name of [
    'PATH',
    'HOME',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SYSTEMROOT',
  ]) {
    if (env[name] !== undefined) result[name] = env[name];
  }
  result.PGHOST = url.hostname.replace(/^\[|\]$/g, '');
  result.PGPORT = url.port || '5432';
  result.PGUSER = decodeURIComponent(url.username);
  result.PGPASSWORD = decodeURIComponent(url.password);
  result.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
  const mapping: Record<string, string> = {
    sslmode: 'PGSSLMODE',
    sslrootcert: 'PGSSLROOTCERT',
    channel_binding: 'PGCHANNELBINDING',
    application_name: 'PGAPPNAME',
    connect_timeout: 'PGCONNECT_TIMEOUT',
  };
  for (const [parameter, variable] of Object.entries(mapping)) {
    const value = url.searchParams.get(parameter);
    if (value !== null) result[variable] = value;
  }
  return result;
}

export function backupDirectory(env: NodeJS.ProcessEnv): string {
  return env.MONVRA_BACKUP_DIR
    ? resolve(env.MONVRA_BACKUP_DIR)
    : fileURLToPath(new URL('../../../data/backups', import.meta.url));
}

export function backupStorageCap(env: NodeJS.ProcessEnv): number {
  const value = env.MONVRA_BACKUP_MAX_BYTES;
  if (value === undefined || value === '') return DEFAULT_CAP;
  const cap = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(cap) || cap <= 0) {
    throw new BackupError('Invalid environment: MONVRA_BACKUP_MAX_BYTES');
  }
  return cap;
}

async function readExactly(
  file: FileHandle,
  length: number,
  position: number,
): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(
      buffer,
      offset,
      length - offset,
      position + offset,
    );
    if (!bytesRead) throw new BackupError('Backup file is truncated');
    offset += bytesRead;
  }
  return buffer;
}

export async function decryptBackupFile(
  path: string,
  encodedKey: string,
  consume?: (chunk: Buffer) => Promise<void>,
): Promise<BackupMetadata> {
  const key = parseBackupKey(encodedKey);
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const prefix = await readExactly(file, PREFIX_LENGTH, 0);
    if (!prefix.subarray(0, 8).equals(MAGIC) || prefix[8] !== VERSION) {
      throw new BackupError('Incompatible backup format');
    }
    const headerLength = prefix.readUInt32BE(9);
    if (headerLength === 0 || headerLength > 65536) {
      throw new BackupError('Incompatible backup format');
    }
    const authenticatedLength = PREFIX_LENGTH + headerLength + NONCE_LENGTH;
    if (size < authenticatedLength + TAG_LENGTH + 5) {
      throw new BackupError('Backup file is truncated');
    }
    const header = await readExactly(
      file,
      headerLength + NONCE_LENGTH,
      PREFIX_LENGTH,
    );
    const authenticated = Buffer.concat([prefix, header]);
    const nonce = header.subarray(headerLength);
    const tag = await readExactly(file, TAG_LENGTH, size - TAG_LENGTH);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(authenticated);
    decipher.setAuthTag(tag);

    let beginning = Buffer.alloc(0);
    const stream = createReadStream(path, {
      start: authenticatedLength,
      end: size - TAG_LENGTH - 1,
    });
    try {
      for await (const chunk of stream) {
        const plain = decipher.update(chunk as Buffer);
        if (beginning.length < 5) {
          beginning = Buffer.concat([beginning, plain]).subarray(0, 5);
        }
        if (consume && plain.length) await consume(plain);
      }
      const final = decipher.final();
      if (beginning.length < 5) {
        beginning = Buffer.concat([beginning, final]).subarray(0, 5);
      }
      if (consume && final.length) await consume(final);
    } catch (error) {
      if (error instanceof BackupError) throw error;
      throw new BackupError(
        'Backup verification failed: wrong key or damaged backup',
      );
    }
    if (!beginning.equals(Buffer.from('PGDMP'))) {
      throw new BackupError('Backup does not contain a PostgreSQL custom dump');
    }
    const metadata = metadataSchema.safeParse(
      JSON.parse(header.subarray(0, headerLength).toString('utf8')),
    );
    if (!metadata.success) throw new BackupError('Incompatible backup format');
    return metadata.data;
  } finally {
    await file.close();
  }
}

export function verifyBackupFile(
  path: string,
  key: string,
): Promise<BackupMetadata> {
  return decryptBackupFile(path, key);
}

export function backupFileName(
  kind: 'daily' | 'pre-upgrade',
  now = new Date(),
): string {
  const timestamp = now.toISOString().replace(/[-:.]/g, '');
  return `monvra-${kind}-${timestamp}-${randomUUID()}.mvbackup`;
}

export type BackupResult = { name: string; size: number };

export const BACKUP_LOCK = 8605006;

type BackupOptions = {
  kind?: 'daily' | 'pre-upgrade';
  now?: Date;
};

async function createLocalBackup(
  env: NodeJS.ProcessEnv,
  options: BackupOptions & { locked?: boolean },
): Promise<BackupResult> {
  const key = parseBackupKey(env.MONVRA_BACKUP_KEY, env.BETTER_AUTH_SECRET);
  const databaseUrl = operatorDatabaseUrl(env);
  const directory = backupDirectory(env);
  const cap = backupStorageCap(env);
  await mkdir(directory, { recursive: true, mode: 0o700 });

  const client = new pg.Client({ connectionString: databaseUrl });
  try {
    await client.connect();
  } catch {
    throw new BackupError('Could not connect to the database for backup');
  }
  const name = backupFileName(options.kind ?? 'daily', options.now);
  const partial = join(directory, `.${name}.${randomUUID()}.partial`);
  const destination = join(directory, name);
  let published = false;
  try {
    if (!options.locked) {
      await client.query('SELECT pg_advisory_lock($1)', [BACKUP_LOCK]);
    }
    let used = 0;
    for (const entry of await readdir(directory)) {
      const info = await lstat(join(directory, entry));
      if (info.isFile()) used += info.size;
    }
    if (used >= cap) {
      throw new BackupError('Backup storage cap exceeded');
    }

    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (
      await client.query<{ id: string }>('SELECT pg_export_snapshot() AS id')
    ).rows[0]!.id;
    const table = await client.query<{ name: string | null }>(
      "SELECT to_regclass('schema_migrations') AS name",
    );
    const migrations = table.rows[0]?.name
      ? (
          await client.query<{ id: string }>(
            'SELECT id FROM schema_migrations ORDER BY id',
          )
        ).rows.map((row) => row.id)
      : [];

    const metadata = Buffer.from(
      JSON.stringify({
        migrations,
        createdAt: (options.now ?? new Date()).toISOString(),
      }),
    );
    const prefix = Buffer.alloc(PREFIX_LENGTH);
    MAGIC.copy(prefix);
    prefix[8] = VERSION;
    prefix.writeUInt32BE(metadata.length, 9);
    const nonce = randomBytes(NONCE_LENGTH);
    const header = Buffer.concat([prefix, metadata, nonce]);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(header);

    const file = await open(partial, 'wx', 0o600);
    let size = 0;
    const write = async (chunk: Buffer) => {
      if (used + size + chunk.length > cap) {
        throw new BackupError('Backup storage cap exceeded');
      }
      await file.writeFile(chunk);
      size += chunk.length;
    };

    try {
      await write(header);
      const child = spawn(
        'pg_dump',
        ['--format=custom', `--snapshot=${snapshot}`],
        {
          env: postgresToolEnvironment(databaseUrl, env),
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      child.stderr.resume();
      const exited = new Promise<void>((resolveExit, rejectExit) => {
        child.once('error', () => {
          rejectExit(new BackupError('Could not start pg_dump'));
        });
        child.once('close', (code) => {
          if (code === 0) resolveExit();
          else rejectExit(new BackupError('pg_dump failed'));
        });
      });
      void exited.catch(() => undefined);
      try {
        for await (const chunk of child.stdout) {
          await write(cipher.update(chunk as Buffer));
        }
        await exited;
        await write(cipher.final());
        await write(cipher.getAuthTag());
        await file.sync();
      } finally {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM');
        }
        await exited.catch(() => undefined);
      }
    } finally {
      await file.close();
    }
    await client.query('COMMIT');

    await link(partial, destination);
    published = true;
    await rm(partial);
    await verifyBackupFile(destination, env.MONVRA_BACKUP_KEY!);
    return { name, size };
  } catch (error) {
    if (published) await rm(destination, { force: true });
    throw error;
  } finally {
    await rm(partial, { force: true });
    await client.end();
  }
}

export async function withBackupLock<T>(
  env: NodeJS.ProcessEnv,
  work: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({
    connectionString: operatorDatabaseUrl(env),
  });
  try {
    try {
      await client.connect();
    } catch {
      throw new BackupError('Could not connect to the database for backup');
    }
    await client.query('SELECT pg_advisory_lock($1)', [BACKUP_LOCK]);
    return await work(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function createBackup(
  env: NodeJS.ProcessEnv,
  options: BackupOptions & { locked?: boolean } = {},
): Promise<BackupResult> {
  const record = async (outcome: 'success' | 'failure') => {
    try {
      await recordBackupOutcome(operatorDatabaseUrl(env), outcome);
    } catch {
      // An invalid database configuration cannot record a backup outcome.
    }
  };
  let result: BackupResult;
  try {
    result = await createStoredBackup(env, options);
  } catch (error) {
    await record('failure');
    throw error;
  }
  await record('success');
  return result;
}

async function createStoredBackup(
  env: NodeJS.ProcessEnv,
  options: BackupOptions & { locked?: boolean },
): Promise<BackupResult> {
  const storage = createBackupStorage(env);
  if (storage.kind === 'local') return createLocalBackup(env, options);

  parseBackupKey(env.MONVRA_BACKUP_KEY, env.BETTER_AUTH_SECRET);
  const databaseUrl = operatorDatabaseUrl(env);
  const cap = backupStorageCap(env);
  const client = new pg.Client({ connectionString: databaseUrl });
  let directory: string | undefined;
  try {
    try {
      await client.connect();
    } catch {
      throw new BackupError('Could not connect to the database for backup');
    }
    if (!options.locked) {
      await client.query('SELECT pg_advisory_lock($1)', [BACKUP_LOCK]);
    }
    const used = (await storage.list()).reduce(
      (total, item) => total + item.size,
      0,
    );
    if (used >= cap) throw new BackupError('Backup storage cap exceeded');

    directory = await mkdtemp(join(tmpdir(), 'monvra-backup-'));
    const result = await createLocalBackup(
      {
        ...env,
        MONVRA_BACKUP_DIR: directory,
        MONVRA_BACKUP_MAX_BYTES: String(cap - used),
      },
      { ...options, locked: true },
    );
    try {
      await storage.write(result.name, join(directory, result.name));
      const downloaded = join(directory, 'verification.mvbackup');
      await storage.read(result.name, downloaded);
      await verifyBackupFile(downloaded, env.MONVRA_BACKUP_KEY!);
    } catch (error) {
      try {
        await storage.delete(result.name);
      } catch {
        throw new BackupError(
          'Backup storage failed and the incomplete remote backup could not be removed',
        );
      }
      throw error;
    }
    return result;
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally {
      await client.end().catch(() => undefined);
    }
  }
}
