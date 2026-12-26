import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBackup } from './backup.js';
import { createBackupStorage } from './backup-storage.js';
import { runOperations } from './operations.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const suffix = randomUUID().replaceAll('-', '');
const sourceName = `monvra_s3_source_${suffix}`;
const targetName = `monvra_s3_target_${suffix}`;
const urlFor = (name: string) => {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
};

const accessKey = 'synthetic-access-key';
const secretKey = 'synthetic-secret-key-for-storage';
const objects = new Map<string, Buffer>();
let directory: string;
let server: https.Server;
let endpoint: string;
let originalCertificates: string[] | undefined;
let failUpload = false;
let corruptDownload = false;
let rejectedRequests = 0;

const sha = (data: Buffer | string) =>
  createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) =>
  createHmac('sha256', key).update(data).digest();

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'monvra-s3-test-'));
  const keyPath = join(directory, 'key.pem');
  const certPath = join(directory, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  );
  const cert = await readFile(certPath, 'utf8');
  originalCertificates = tls.getCACertificates('default');
  tls.setDefaultCACertificates([...originalCertificates, cert]);

  server = https.createServer(
    { key: await readFile(keyPath), cert },
    async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks);
      const url = new URL(req.url ?? '/', endpoint);
      const authorization = req.headers.authorization ?? '';
      const match =
        /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+), SignedHeaders=([^,]+), Signature=([a-f0-9]+)$/.exec(
          authorization,
        );
      let valid = false;
      if (match && match[1] === accessKey) {
        const signedHeaders = match[3]!;
        const canonicalHeaders = signedHeaders
          .split(';')
          .map((name) => `${name}:${String(req.headers[name] ?? '').trim()}\n`)
          .join('');
        const query = [...url.searchParams.entries()]
          .map(
            ([key, value]) =>
              `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
          )
          .sort()
          .join('&');
        const payloadHash = String(req.headers['x-amz-content-sha256']);
        const canonical = [
          req.method,
          url.pathname,
          query,
          canonicalHeaders,
          signedHeaders,
          payloadHash,
        ].join('\n');
        const date = String(req.headers['x-amz-date']);
        const scope = match[2]!;
        const toSign = ['AWS4-HMAC-SHA256', date, scope, sha(canonical)].join(
          '\n',
        );
        const signing = hmac(
          hmac(hmac(hmac(`AWS4${secretKey}`, date.slice(0, 8)), 'auto'), 's3'),
          'aws4_request',
        );
        valid =
          payloadHash === sha(body) &&
          createHmac('sha256', signing).update(toSign).digest('hex') ===
            match[4];
      }
      if (!valid) {
        rejectedRequests++;
        res.writeHead(403);
        res.end(`invalid credentials ${secretKey}`);
        return;
      }

      const prefix = '/private-backups';
      if (!url.pathname.startsWith(prefix)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const key = decodeURIComponent(url.pathname.slice(prefix.length + 1));
      if (!key && req.method === 'GET') {
        const entries = [...objects.entries()]
          .filter(([name]) =>
            name.startsWith(url.searchParams.get('prefix') ?? ''),
          )
          .sort(([a], [b]) => a.localeCompare(b));
        const start = Number(url.searchParams.get('continuation-token') ?? 0);
        const page = entries.slice(start, start + 1);
        const truncated = start + 1 < entries.length;
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(
          `<ListBucketResult><IsTruncated>${truncated}</IsTruncated>${page
            .map(
              ([name, data]) =>
                `<Contents><Key>${name}</Key><Size>${data.length}</Size></Contents>`,
            )
            .join('')}${
            truncated
              ? `<NextContinuationToken>${start + 1}</NextContinuationToken>`
              : ''
          }</ListBucketResult>`,
        );
        return;
      }
      if (req.method === 'PUT') {
        if (failUpload) {
          objects.set(key, body.subarray(0, 10));
          res.writeHead(500);
          res.end(secretKey);
          return;
        }
        objects.set(key, body);
        res.writeHead(200);
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const data = objects.get(key);
        if (!data) {
          res.writeHead(404);
          res.end();
          return;
        }
        const output = Buffer.from(data);
        if (corruptDownload) output[output.length - 1]! ^= 1;
        res.writeHead(200);
        res.end(output);
        return;
      }
      if (req.method === 'DELETE') {
        objects.delete(key);
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(405);
      res.end();
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await admin.connect();
  await admin.query(`CREATE DATABASE ${sourceName}`);
  await admin.query(`CREATE DATABASE ${targetName}`);
  const pool = new pg.Pool({ connectionString: urlFor(sourceName) });
  try {
    await migratePostgres(pool);
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified")
       VALUES ('synthetic', 'Synthetic', 's3@example.com', false)`,
    );
  } finally {
    await pool.end();
  }
});

beforeEach(() => {
  objects.clear();
  failUpload = false;
  corruptDownload = false;
});

afterAll(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (originalCertificates) tls.setDefaultCACertificates(originalCertificates);
  await admin.query(`DROP DATABASE IF EXISTS ${sourceName} WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS ${targetName} WITH (FORCE)`);
  await admin.end();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const backupKey = randomBytes(32).toString('hex');

function env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    MONVRA_ENV: 'test',
    DATABASE_URL: urlFor(sourceName),
    MONVRA_RESTORE_DATABASE_URL: urlFor(targetName),
    MONVRA_BACKUP_KEY: backupKey,
    MONVRA_BACKUP_DIR: join(directory, 'local'),
    MONVRA_BACKUP_STORAGE: 's3',
    MONVRA_S3_ENDPOINT: endpoint,
    MONVRA_S3_REGION: 'auto',
    MONVRA_S3_BUCKET: 'private-backups',
    MONVRA_S3_ACCESS_KEY_ID: accessKey,
    MONVRA_S3_SECRET_ACCESS_KEY: secretKey,
    ...extra,
  };
}

test('stores, lists, reads, restores, and deletes encrypted remote backups', async () => {
  const storage = createBackupStorage(env());
  const first = await createBackup(env());
  const second = await createBackup(env());
  expect((await storage.list()).map((item) => item.name).sort()).toEqual(
    [first.name, second.name].sort(),
  );
  const stored = objects.get(`monvra/${first.name}`)!;
  expect(stored.subarray(0, 8).toString()).toBe('MONVRABK');
  expect(stored.includes(Buffer.from('s3@example.com'))).toBe(false);

  const downloaded = join(directory, 'downloaded.mvbackup');
  await storage.read(first.name, downloaded);
  expect(await readFile(downloaded)).toEqual(stored);

  await runOperations(['restore', '--backup', first.name], env());
  const target = new pg.Pool({ connectionString: urlFor(targetName) });
  try {
    expect((await target.query('SELECT email FROM "user"')).rows).toEqual([
      { email: 's3@example.com' },
    ]);
  } finally {
    await target.end();
  }

  await storage.delete(first.name);
  expect((await storage.list()).map((item) => item.name)).toEqual([
    second.name,
  ]);
});

test('defaults to local storage and rejects incomplete or insecure remote configuration', async () => {
  const local = createBackupStorage({
    MONVRA_BACKUP_DIR: join(directory, 'default-local'),
  });
  const file = join(directory, 'sample');
  await writeFile(file, 'encrypted sample');
  const name =
    'monvra-daily-20261226T120000000Z-00000000-0000-4000-8000-000000000000.mvbackup';
  await local.write(name, file);
  expect(await local.list()).toEqual([{ name, size: 16 }]);
  expect(await readdir(join(directory, 'default-local'))).toEqual([name]);

  for (const extra of [
    { MONVRA_S3_SECRET_ACCESS_KEY: '' },
    { MONVRA_S3_BUCKET: '' },
    { MONVRA_S3_ENDPOINT: 'http://127.0.0.1:9000' },
    { MONVRA_BACKUP_STORAGE: '' },
    { MONVRA_BACKUP_STORAGE: 'unknown' },
  ]) {
    expect(() => createBackupStorage(env(extra))).toThrow();
  }
});

test('failed uploads and verification preserve existing remote backups without exposing credentials', async () => {
  const first = await createBackup(env());
  const original = Buffer.from(objects.get(`monvra/${first.name}`)!);

  failUpload = true;
  await expect(createBackup(env())).rejects.toThrow(/storage/i);
  failUpload = false;

  corruptDownload = true;
  await expect(createBackup(env())).rejects.toThrow();
  corruptDownload = false;

  const wrong = createBackupStorage(
    env({ MONVRA_S3_SECRET_ACCESS_KEY: 'wrong-secret' }),
  );
  const error = await wrong.list().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(Error);
  expect(String(error)).not.toContain(secretKey);
  expect(String(error)).not.toContain('wrong-secret');
  expect(rejectedRequests).toBeGreaterThan(0);

  await expect(
    createBackup(
      env({ MONVRA_BACKUP_MAX_BYTES: String(original.length + 10) }),
    ),
  ).rejects.toThrow(/storage cap/i);

  expect([...objects.keys()]).toEqual([`monvra/${first.name}`]);
  expect(objects.get(`monvra/${first.name}`)).toEqual(original);
});
