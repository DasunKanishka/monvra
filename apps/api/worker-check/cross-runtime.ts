import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { createBackup } from '../src/backup.js';
import { restoreBackup } from '../src/restore.js';

type Runtime = {
  dispatchFetch(
    url: string,
    init?: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    },
  ): Promise<Response>;
  dispose(): Promise<void>;
};

export async function checkCrossRuntimeRestore(options: {
  image: string;
  admin: pg.Client;
  databaseUrl: string;
  authSecret: string;
  cookies: Map<string, string>;
  email: string;
  password: string;
  totpCode(): string;
  temporary: string;
  startWorker(databaseUrl: string): Promise<Runtime>;
}) {
  const { admin, temporary } = options;
  const databases: string[] = [];
  let container: string | undefined;
  let restoredWorker: Runtime | undefined;
  const backupKey = randomBytes(32).toString('hex');
  const jar = new Map(options.cookies);
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join(';');

  async function signIn(
    send: (path: string, body?: unknown) => Promise<Response>,
  ) {
    jar.clear();
    for (const [path, body] of [
      [
        '/api/auth/sign-in/email',
        { email: options.email, password: options.password },
      ],
      ['/api/auth/two-factor/verify-totp', null],
    ] as const) {
      const response = await send(path, body ?? { code: options.totpCode() });
      for (const value of response.headers.getSetCookie()) {
        const pair = value.split(';', 1)[0]!;
        const index = pair.indexOf('=');
        const name = pair.slice(0, index);
        const content = pair.slice(index + 1);
        if (content) jar.set(name, content);
        else jar.delete(name);
      }
      const text = await response.text();
      assert(response.ok, `${path}: ${response.status} ${text}`);
    }
  }

  const docker = (...args: string[]) =>
    execFileSync('docker', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

  async function snapshot(databaseUrl: string) {
    const db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    try {
      const result: Record<string, unknown> = {};
      for (const table of [
        'financial_account',
        'ledger_transaction',
        'journal_entry',
        'posting',
        'import_batch',
        'migration_batch',
        'temporary_files',
      ]) {
        result[table] = (
          await db.query(
            `SELECT row_to_json(t)::text AS row FROM "${table}" t ORDER BY 1`,
          )
        ).rows;
      }
      return result;
    } finally {
      await db.end();
    }
  }

  async function pendingImports(databaseUrl: string): Promise<string[]> {
    const db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    try {
      const result = await db.query<{ importBatchId: string }>(
        `SELECT "importBatchId" FROM temporary_files
         WHERE "importBatchId" IS NOT NULL ORDER BY "createdAt", "importBatchId"`,
      );
      return result.rows.map((row) => row.importBatchId);
    } finally {
      await db.end();
    }
  }

  async function transfer(source: string, target: string) {
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      MONVRA_ENV: 'test',
      DATABASE_URL: source,
      MONVRA_RESTORE_DATABASE_URL: target,
      MONVRA_BACKUP_KEY: backupKey,
      MONVRA_BACKUP_DIR: join(temporary, 'backups'),
      BETTER_AUTH_SECRET: options.authSecret,
    };
    const backup = await createBackup(env);
    await restoreBackup(env, join(env.MONVRA_BACKUP_DIR, backup.name));
    assert.deepEqual(await snapshot(target), await snapshot(source));
    // The synthetic source already used its authentication attempts.
    const db = new pg.Client({ connectionString: target });
    await db.connect();
    try {
      await db.query('DELETE FROM "rateLimit"');
    } finally {
      await db.end();
    }
  }

  async function createDatabase() {
    const name = `monvra_cross_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`CREATE DATABASE ${name}`);
    databases.push(name);
    const url = new URL(options.databaseUrl);
    url.pathname = `/${name}`;
    return url.toString();
  }

  try {
    const db = new pg.Client({ connectionString: options.databaseUrl });
    let accountId: string;
    await db.connect();
    try {
      accountId = (
        await db.query<{ id: string }>(
          `SELECT a.id FROM financial_account a JOIN "user" u ON u.id = a."userId"
           WHERE u.email = $1 AND a.name = 'Synthetic cash'`,
          [options.email],
        )
      ).rows[0]!.id;
    } finally {
      await db.end();
    }
    restoredWorker = await options.startWorker(options.databaseUrl);
    const second = await restoredWorker.dispatchFetch(
      'http://127.0.0.1:8787/api/import/preview',
      {
        method: 'POST',
        headers: {
          cookie: cookieHeader(),
          origin: 'http://127.0.0.1:5173',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          accountId,
          parser: 'csv',
          contents:
            'Date,Amount,Description\n2026-12-23,-8.00,Second pending import\n',
          mapping: {
            date: 'Date',
            amount: 'Amount',
            description: 'Description',
          },
        }),
      },
    );
    assert(second.ok, `Second pending import failed: ${await second.text()}`);
    await restoredWorker.dispose();
    restoredWorker = undefined;

    const containerDatabase = await createDatabase();
    await transfer(options.databaseUrl, containerDatabase);

    const internal = new URL(containerDatabase);
    internal.hostname = 'host.docker.internal';
    const envFile = join(temporary, 'container.env');
    writeFileSync(
      envFile,
      Object.entries({
        MONVRA_ENV: 'test',
        DATABASE_URL: internal.toString(),
        BETTER_AUTH_SECRET: options.authSecret,
        BETTER_AUTH_URL: 'http://127.0.0.1:8787',
        PORT: '8787',
      })
        .map(([key, value]) => `${key}=${value}`)
        .join('\n'),
      { mode: 0o600 },
    );
    container = `monvra-cross-${randomUUID().slice(0, 8)}`;
    docker(
      'run',
      '-d',
      '--name',
      container,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--env-file',
      envFile,
      '-p',
      '127.0.0.1::8787',
      options.image,
    );
    const port = docker('port', container, '8787/tcp').split(':').pop();
    const base = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        if ((await fetch(`${base}/health/ready`)).status === 200) {
          ready = true;
          break;
        }
      } catch {
        // The container may still be starting.
      }
      await new Promise((done) => setTimeout(done, 200));
    }
    assert(ready, 'Restored container did not become ready');

    const sendContainer = async (path: string, body?: unknown) => {
      const response = await fetch(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          cookie: cookieHeader(),
          origin: 'http://127.0.0.1:5173',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      assert(response.ok, `Container ${path}: ${response.status} ${text}`);
      return text;
    };
    const oldContainerSession = await fetch(`${base}/api/ledger/accounts`, {
      headers: { cookie: cookieHeader() },
    });
    assert.equal(oldContainerSession.status, 401);
    await signIn(async (path, body) =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: {
          cookie: cookieHeader(),
          origin: 'http://127.0.0.1:5173',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    );
    assert(
      (await sendContainer('/api/ledger/accounts')).includes('Synthetic cash'),
      'Container did not read restored Worker data',
    );
    const pending = await pendingImports(containerDatabase);
    assert.equal(pending.length, 2);
    await sendContainer(`/api/import/batches/${pending[0]}/commit`, {});
    await sendContainer('/api/ledger/accounts', {
      name: 'Restored container account',
      kind: 'cash',
      currency: 'LKR',
    });
    docker('stop', container);

    const workerDatabase = await createDatabase();
    await transfer(containerDatabase, workerDatabase);
    restoredWorker = await options.startWorker(workerDatabase);
    const sendWorker = async (path: string, body?: unknown) => {
      const response = await restoredWorker!.dispatchFetch(
        `http://127.0.0.1:8787${path}`,
        {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            cookie: cookieHeader(),
            origin: 'http://127.0.0.1:5173',
            ...(body === undefined
              ? {}
              : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      const text = await response.text();
      assert(response.ok, `Worker ${path}: ${response.status} ${text}`);
      return text;
    };
    const oldWorkerSession = await restoredWorker.dispatchFetch(
      'http://127.0.0.1:8787/api/ledger/accounts',
      { method: 'GET', headers: { cookie: cookieHeader() } },
    );
    assert.equal(oldWorkerSession.status, 401);
    await oldWorkerSession.arrayBuffer();
    await signIn(async (path, body) =>
      restoredWorker!.dispatchFetch(`http://127.0.0.1:8787${path}`, {
        method: 'POST',
        headers: {
          cookie: cookieHeader(),
          origin: 'http://127.0.0.1:5173',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    );
    const accounts = await sendWorker('/api/ledger/accounts');
    assert(accounts.includes('Synthetic cash'));
    assert(accounts.includes('Restored container account'));
    const remaining = await pendingImports(workerDatabase);
    assert.equal(remaining.length, 1);
    await sendWorker(`/api/import/batches/${remaining[0]}/commit`, {});
    assert(
      (await sendWorker('/api/account/export')).includes(
        'Second pending import',
      ),
      'Worker did not commit the restored container import',
    );
    return {
      workerToContainer: 'ok',
      containerToWorker: 'ok',
    };
  } catch (error) {
    if (container) {
      try {
        execFileSync('docker', ['logs', '--tail', '40', container], {
          stdio: 'inherit',
        });
      } catch {
        // Preserve the original failure.
      }
    }
    throw error;
  } finally {
    try {
      await restoredWorker?.dispose();
    } finally {
      try {
        if (container) {
          try {
            docker('rm', '-f', container);
          } catch {
            // The container may not have been created.
          }
        }
      } finally {
        for (const name of databases) {
          await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
        }
      }
    }
  }
}
