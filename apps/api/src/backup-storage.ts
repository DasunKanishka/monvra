import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  copyFile,
  link,
  lstat,
  mkdir,
  readdir,
  rm,
  stat,
} from 'node:fs/promises';
import https from 'node:https';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

export class StorageError extends Error {}

export type StoredBackup = { name: string; size: number };

export interface BackupStorage {
  readonly kind: 'local' | 's3';
  list(): Promise<StoredBackup[]>;
  write(name: string, path: string): Promise<void>;
  read(name: string, destination: string): Promise<void>;
  delete(name: string): Promise<void>;
}

const recognized =
  /^monvra-(daily|pre-upgrade)-\d{8}T\d{9}Z-[0-9a-f-]{36}\.mvbackup$/;

function checkName(name: string): void {
  if (!recognized.test(name)) {
    throw new StorageError('Unrecognised backup storage object');
  }
}

function localStorage(env: NodeJS.ProcessEnv): BackupStorage {
  const directory = env.MONVRA_BACKUP_DIR
    ? resolve(env.MONVRA_BACKUP_DIR)
    : fileURLToPath(new URL('../../../data/backups', import.meta.url));
  return {
    kind: 'local',
    async list() {
      let entries: string[];
      try {
        entries = await readdir(directory);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
      const result: StoredBackup[] = [];
      for (const name of entries.sort()) {
        const info = await lstat(join(directory, name));
        if (info.isFile()) result.push({ name, size: info.size });
      }
      return result;
    },
    async write(name, path) {
      checkName(name);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const partial = join(directory, `.${name}.${randomUUID()}.partial`);
      try {
        await copyFile(path, partial, 1);
        await link(partial, join(directory, name));
      } finally {
        await rm(partial, { force: true });
      }
    },
    async read(name, destination) {
      checkName(name);
      await copyFile(join(directory, name), destination, 1);
    },
    async delete(name) {
      checkName(name);
      await rm(join(directory, name), { force: true });
    },
  };
}

const sha256 = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) =>
  createHmac('sha256', key).update(value).digest();
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

function xmlDecode(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (match, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        return String.fromCodePoint(parseInt(entity.slice(2), 16));
      }
      if (entity.startsWith('#')) {
        return String.fromCodePoint(parseInt(entity.slice(1), 10));
      }
      return (
        {
          amp: '&',
          lt: '<',
          gt: '>',
          quot: '"',
          apos: "'",
        }[entity] ?? match
      );
    },
  );
}

function xmlValue(xml: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return match ? xmlDecode(match[1]!) : undefined;
}

const S3_FIELDS = [
  'MONVRA_S3_ENDPOINT',
  'MONVRA_S3_REGION',
  'MONVRA_S3_BUCKET',
  'MONVRA_S3_ACCESS_KEY_ID',
  'MONVRA_S3_SECRET_ACCESS_KEY',
] as const;

function s3Storage(env: NodeJS.ProcessEnv): BackupStorage {
  const missing = S3_FIELDS.filter((field) => !env[field]);
  if (missing.length) {
    throw new StorageError(`Invalid environment: ${missing.join(', ')}`);
  }
  let endpoint: URL;
  try {
    endpoint = new URL(env.MONVRA_S3_ENDPOINT!);
  } catch {
    throw new StorageError('Invalid environment: MONVRA_S3_ENDPOINT');
  }
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.pathname !== '/'
  ) {
    throw new StorageError('Invalid environment: MONVRA_S3_ENDPOINT');
  }
  const region = env.MONVRA_S3_REGION!;
  const bucket = env.MONVRA_S3_BUCKET!;
  if (!/^[a-z0-9-]+$/.test(region)) {
    throw new StorageError('Invalid environment: MONVRA_S3_REGION');
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new StorageError('Invalid environment: MONVRA_S3_BUCKET');
  }
  const accessKey = env.MONVRA_S3_ACCESS_KEY_ID!;
  const secretKey = env.MONVRA_S3_SECRET_ACCESS_KEY!;
  const prefix = 'monvra/';

  async function request(
    method: 'GET' | 'PUT' | 'DELETE',
    name = '',
    query: Record<string, string> = {},
    upload?: string,
  ): Promise<import('node:http').IncomingMessage> {
    let payloadHash = sha256('');
    let length = 0;
    if (upload) {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(upload)) {
        hash.update(chunk as Buffer);
      }
      payloadHash = hash.digest('hex');
      length = (await stat(upload)).size;
    }
    const path =
      `/${encode(bucket)}` +
      (name ? `/${(prefix + name).split('/').map(encode).join('/')}` : '');
    const canonicalQuery = Object.entries(query)
      .map(([key, value]) => [encode(key), encode(value)] as const)
      .sort(([a, av], [b, bv]) =>
        a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0,
      )
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = date.slice(0, 8);
    const headers: Record<string, string> = {
      host: endpoint.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': date,
    };
    if (env.MONVRA_S3_SESSION_TOKEN) {
      headers['x-amz-security-token'] = env.MONVRA_S3_SESSION_TOKEN;
    }
    const signedHeaders = Object.keys(headers).sort();
    const canonicalHeaders = signedHeaders
      .map((header) => `${header}:${headers[header]!.trim()}\n`)
      .join('');
    const canonicalRequest = [
      method,
      path,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders.join(';'),
      payloadHash,
    ].join('\n');
    const scope = `${day}/${region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      date,
      scope,
      sha256(canonicalRequest),
    ].join('\n');
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${secretKey}`, day), region), 's3'),
      'aws4_request',
    );
    const signature = createHmac('sha256', signingKey)
      .update(stringToSign)
      .digest('hex');
    headers.authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders.join(';')}, Signature=${signature}`;
    if (upload) {
      headers['content-length'] = String(length);
      headers['content-type'] = 'application/octet-stream';
    }

    return new Promise((resolveRequest, reject) => {
      const req = https.request(
        {
          protocol: 'https:',
          hostname: endpoint.hostname.replace(/^\[|\]$/g, ''),
          port: endpoint.port || 443,
          method,
          path: path + (canonicalQuery ? `?${canonicalQuery}` : ''),
          headers,
          timeout: 60000,
        },
        (response) => {
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            response.resume();
            reject(
              new StorageError(
                `Backup storage request failed (${method}, HTTP ${status})`,
              ),
            );
            return;
          }
          resolveRequest(response);
        },
      );
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', () =>
        reject(new StorageError('Backup storage request failed')),
      );
      if (upload) {
        const stream = createReadStream(upload);
        stream.on('error', () => req.destroy(new Error('upload failed')));
        req.on('close', () => stream.destroy());
        stream.pipe(req);
      } else {
        req.end();
      }
    });
  }

  async function text(response: import('node:http').IncomingMessage) {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of response) chunks.push(Buffer.from(chunk));
      return Buffer.concat(chunks).toString('utf8');
    } catch {
      throw new StorageError('Backup storage response failed');
    }
  }

  return {
    kind: 's3',
    async list() {
      const result: StoredBackup[] = [];
      let token: string | undefined;
      const seen = new Set<string>();
      do {
        const query: Record<string, string> = {
          'list-type': '2',
          prefix,
        };
        if (token) query['continuation-token'] = token;
        const xml = await text(await request('GET', '', query));
        if (!xml.includes('<ListBucketResult')) {
          throw new StorageError('Backup storage returned an invalid listing');
        }
        for (const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const key = xmlValue(match[1]!, 'Key');
          const size = Number(xmlValue(match[1]!, 'Size'));
          if (
            !key?.startsWith(prefix) ||
            !Number.isSafeInteger(size) ||
            size < 0
          ) {
            throw new StorageError(
              'Backup storage returned an invalid listing',
            );
          }
          result.push({ name: key.slice(prefix.length), size });
        }
        const truncated = xmlValue(xml, 'IsTruncated');
        if (truncated === 'true') {
          token = xmlValue(xml, 'NextContinuationToken');
          if (!token || seen.has(token)) {
            throw new StorageError(
              'Backup storage returned an invalid listing',
            );
          }
          seen.add(token);
        } else {
          token = undefined;
        }
      } while (token);
      return result;
    },
    async write(name, path) {
      checkName(name);
      // Uploads use the private bucket's default access; no public ACL is sent.
      if ((await stat(path)).size > 5_000_000_000) {
        throw new StorageError(
          'Backup exceeds the 5 GB limit for a single storage upload',
        );
      }
      const response = await request('PUT', name, {}, path);
      response.resume();
    },
    async read(name, destination) {
      checkName(name);
      const response = await request('GET', name);
      try {
        await pipeline(
          response,
          createWriteStream(destination, { flags: 'wx', mode: 0o600 }),
        );
      } catch {
        await rm(destination, { force: true });
        throw new StorageError('Backup storage download failed');
      }
    },
    async delete(name) {
      checkName(name);
      const response = await request('DELETE', name);
      response.resume();
    },
  };
}

export function createBackupStorage(env: NodeJS.ProcessEnv): BackupStorage {
  const mode = env.MONVRA_BACKUP_STORAGE;
  if (mode === 's3') return s3Storage(env);
  if (mode && mode !== 'local') {
    throw new StorageError('Invalid environment: MONVRA_BACKUP_STORAGE');
  }
  const configured = [...S3_FIELDS, 'MONVRA_S3_SESSION_TOKEN' as const].some(
    (field) => Boolean(env[field]),
  );
  if (configured) {
    throw new StorageError(
      'Invalid environment: MONVRA_BACKUP_STORAGE conflicts with S3 settings',
    );
  }
  return localStorage(env);
}
