import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { migratePostgres } from '@monvra/infra-db';
import type { Workbook as ExcelWorkbook } from 'exceljs';
import pg from 'pg';
import { writeSyntheticActualZip } from '../src/migration-fixture.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const require = createRequire(join(root, 'apps/api/package.json'));
const wranglerRequire = createRequire(require.resolve('wrangler/package.json'));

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
  ready: Promise<URL>;
};

type Result = {
  operation: string;
  status: number | 'error';
  ok: boolean;
  durationMs: number | null;
  cpuMs: number | null;
  rssMiB: number | null;
  queries: number | null;
  error?: string;
};

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  }
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((chunk) => Number.parseInt(chunk, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 15;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    '0',
  );
}

class Client {
  cookies = new Map<string, string>();
  constructor(private runtime: Runtime) {}

  async send(path: string, body?: unknown) {
    const headers: Record<string, string> = {
      origin: 'http://127.0.0.1:5173',
      cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await this.runtime.dispatchFetch(
      `http://127.0.0.1:8787${path}`,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';', 1)[0]!;
      const index = pair.indexOf('=');
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return { response, bytes: Buffer.from(await response.arrayBuffer()) };
  }
}

const results: Result[] = [];

function runtimeUsage(): { cpuMs: number; rssMiB: number } | null {
  try {
    const output = execFileSync('ps', ['-axo', 'pid=,ppid=,time=,rss=,comm='], {
      encoding: 'utf8',
    });
    const processes = output
      .trim()
      .split('\n')
      .map((line) => {
        const match = line
          .trim()
          .match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/);
        return match
          ? {
              pid: Number(match[1]),
              parent: Number(match[2]),
              time: match[3]!,
              rss: Number(match[4]),
              command: match[5]!,
            }
          : undefined;
      })
      .filter((item) => item !== undefined);
    const descendants = new Set([process.pid]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const item of processes) {
        if (descendants.has(item.parent) && !descendants.has(item.pid)) {
          descendants.add(item.pid);
          changed = true;
        }
      }
    }
    const workers = processes.filter(
      (item) =>
        descendants.has(item.pid) && /(^|\/)workerd$/.test(item.command),
    );
    if (!workers.length) return null;
    let cpuMs = 0;
    let rss = 0;
    for (const worker of workers) {
      const seconds = worker.time
        .split(':')
        .reduce((sum, part) => sum * 60 + Number(part), 0);
      cpuMs += seconds * 1000;
      rss += worker.rss;
    }
    return { cpuMs, rssMiB: rss / 1024 };
  } catch {
    return null;
  }
}

function numeric(value: string | null): number | null {
  return value === null ? null : Number(value);
}

async function measure(
  client: Client,
  operation: string,
  path: string,
  body?: unknown,
  verify?: (bytes: Buffer) => void,
  // The JSON responses are inspected only by this local test harness.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  try {
    const before = runtimeUsage();
    const { response, bytes } = await client.send(path, body);
    const after = runtimeUsage();
    const result: Result = {
      operation,
      status: response.status,
      ok: response.ok,
      durationMs: numeric(response.headers.get('x-check-duration')),
      cpuMs:
        before && after
          ? Number((after.cpuMs - before.cpuMs).toFixed(2))
          : null,
      rssMiB: after ? Number(after.rssMiB.toFixed(1)) : null,
      queries: numeric(response.headers.get('x-check-queries')),
    };
    results.push(result);
    if (!response.ok) {
      result.error = bytes.toString('utf8').slice(0, 500);
      console.error(`${operation}: ${response.status} ${result.error}`);
      return undefined;
    }
    try {
      verify?.(bytes);
    } catch (error) {
      result.ok = false;
      result.error = String(error);
      console.error(`${operation}: ${result.error}`);
    }
    if (response.headers.get('content-type')?.includes('application/json')) {
      return JSON.parse(bytes.toString('utf8'));
    }
    return bytes;
  } catch (error) {
    results.push({
      operation,
      status: 'error',
      ok: false,
      durationMs: null,
      cpuMs: null,
      rssMiB: null,
      queries: null,
      error: String(error),
    });
    console.error(`${operation}: ${String(error)}`);
    return undefined;
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  const temporary = mkdtempSync(join(tmpdir(), 'monvra-worker-check-'));
  const adminUrl =
    process.env.MONVRA_CHECK_DATABASE_URL ??
    'postgres://monvra:monvra@127.0.0.1:5432/monvra';
  const admin = new pg.Client({ connectionString: adminUrl });
  const databaseName = `monvra_check_${randomUUID().replaceAll('-', '')}`;
  let created = false;
  let runtime: Runtime | undefined;

  try {
    const wrangler = join(
      dirname(require.resolve('wrangler/package.json')),
      'bin/wrangler.js',
    );
    execFileSync(
      process.execPath,
      [
        wrangler,
        'deploy',
        '--dry-run',
        '--config',
        join(here, 'wrangler.json'),
        '--outdir',
        temporary,
      ],
      {
        cwd: root,
        stdio: 'inherit',
        env: {
          ...process.env,
          WRANGLER_SEND_METRICS: 'false',
          WRANGLER_LOG_PATH: join(temporary, 'logs'),
        },
      },
    );
    const scripts = readdirSync(temporary).filter((name) =>
      /\.(js|woff|ttf)$/.test(name),
    );
    const bundle = scripts.map((name) => readFileSync(join(temporary, name)));
    const sizes = {
      bytes: bundle.reduce((sum, item) => sum + item.length, 0),
      gzipBytes: bundle.reduce((sum, item) => sum + gzipSync(item).length, 0),
    };

    await admin.connect();
    await admin.query(`CREATE DATABASE ${databaseName}`);
    created = true;
    const url = new URL(adminUrl);
    url.pathname = `/${databaseName}`;
    const pool = new pg.Pool({ connectionString: url.toString() });
    try {
      await migratePostgres(pool);
    } finally {
      await pool.end();
    }

    const miniflare = await import(
      pathToFileURL(wranglerRequire.resolve('miniflare')).href
    );
    runtime = new miniflare.Miniflare(
      miniflare.convertV4MiniflareOptions({
        modules: [
          {
            type: 'ESModule',
            path: join(temporary, 'feasibility-worker.js'),
          },
          ...readdirSync(temporary)
            .filter((name) => /\.(woff|ttf)$/.test(name))
            .map((name) => ({ type: 'Data', path: join(temporary, name) })),
        ],
        modulesRoot: temporary,
        compatibilityDate: '2026-12-17',
        compatibilityFlags: ['nodejs_compat'],
        bindings: {
          MONVRA_ENV: 'test',
          DATABASE_URL: url.toString(),
          BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
        },
      }),
    ) as Runtime;

    await runtime.ready;
    const client = new Client(runtime);
    const password = 'synthetic-password-for-worker-check';
    const email = `worker-${randomUUID()}@example.com`;
    await measure(client, 'Registration', '/api/auth/sign-up/email', {
      name: 'Synthetic owner',
      email,
      password,
    });
    await measure(client, 'Password sign-in', '/api/auth/sign-in/email', {
      email,
      password,
    });
    const enabled = await measure(
      client,
      'TOTP enrollment',
      '/api/auth/two-factor/enable',
      { password, method: 'totp' },
    );
    const secret = enabled?.totpURI
      ? new URL(enabled.totpURI).searchParams.get('secret')
      : null;
    assert(secret, 'TOTP enrollment did not return a secret');
    await measure(
      client,
      'TOTP verification',
      '/api/auth/two-factor/verify-totp',
      {
        code: totp(secret),
      },
    );
    await client.send('/api/auth/sign-out', {});
    await measure(
      client,
      'Password sign-in with TOTP',
      '/api/auth/sign-in/email',
      { email, password },
      (bytes) =>
        assert(
          JSON.parse(bytes.toString()).twoFactorRedirect === true,
          'Expected a second-factor challenge',
        ),
    );
    await measure(client, 'TOTP sign-in', '/api/auth/two-factor/verify-totp', {
      code: totp(secret),
    });

    const account = await measure(
      client,
      'Create account',
      '/api/ledger/accounts',
      { name: 'Synthetic cash', kind: 'cash', currency: 'LKR' },
    );
    assert(account?.id, 'Account creation failed');
    await measure(client, 'Ledger posting', '/api/ledger/transactions', {
      date: '2026-12-23',
      kind: 'opening_balance',
      accountId: account.id,
      amountMinor: 20000,
      currency: 'LKR',
    });

    const mapping = {
      date: 'Date',
      amount: 'Amount',
      description: 'Description',
    };
    const csv = await measure(
      client,
      'CSV import preview',
      '/api/import/preview',
      {
        accountId: account.id,
        parser: 'csv',
        contents: 'Date,Amount,Description\n2026-12-23,-25.00,Market\n',
        mapping,
      },
    );
    if (csv?.id) {
      await measure(
        client,
        'CSV import commit',
        `/api/import/batches/${csv.id}/commit`,
        {},
      );
    }

    const { Workbook } = require('exceljs') as {
      Workbook: new () => ExcelWorkbook;
    };
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Statement');
    sheet.addRow(['Date', 'Amount', 'Description']);
    sheet.addRow(['2026-12-22', '-10.00', 'Bus']);
    const contentsBase64 = Buffer.from(
      await workbook.xlsx.writeBuffer(),
    ).toString('base64');
    await measure(client, 'XLSX import inspection', '/api/import/spreadsheet', {
      parser: 'xlsx',
      contentsBase64,
    });
    const xlsx = await measure(
      client,
      'XLSX import preview',
      '/api/import/preview',
      {
        accountId: account.id,
        parser: 'xlsx',
        contentsBase64,
        worksheet: 'Statement',
        mapping,
      },
    );
    if (xlsx?.id) {
      await measure(
        client,
        'XLSX import commit',
        `/api/import/batches/${xlsx.id}/commit`,
        {},
      );
    }

    const range = '?fromOn=2026-12-01&toOn=2026-12-31';
    await measure(
      client,
      'PDF report',
      `/api/reports/download.pdf${range}`,
      undefined,
      (bytes) =>
        assert(bytes.subarray(0, 5).toString() === '%PDF-', 'Invalid PDF'),
    );
    await measure(
      client,
      'XLSX report',
      `/api/reports/download.xlsx${range}`,
      undefined,
      (bytes) =>
        assert(bytes.subarray(0, 2).toString() === 'PK', 'Invalid XLSX'),
    );
    await measure(
      client,
      'Account export',
      '/api/account/export',
      undefined,
      (bytes) =>
        assert(
          bytes.toString().includes('Synthetic cash'),
          'Export is missing the synthetic account',
        ),
    );

    // Actual Budget migration requires a separate empty workspace.
    const migrationClient = new Client(runtime);
    await migrationClient.send('/api/auth/sign-up/email', {
      name: 'Synthetic migration owner',
      email: `migration-${randomUUID()}@example.com`,
      password,
    });
    const migrationEnabled = await migrationClient.send(
      '/api/auth/two-factor/enable',
      { password, method: 'totp' },
    );
    const migrationSecret = new URL(
      JSON.parse(migrationEnabled.bytes.toString()).totpURI,
    ).searchParams.get('secret')!;
    await migrationClient.send('/api/auth/two-factor/verify-totp', {
      code: totp(migrationSecret),
    });
    const migration = await measure(
      migrationClient,
      'Actual Budget migration preview',
      '/api/import/migration/preview',
      {
        source: 'actual',
        contentsBase64: Buffer.from(writeSyntheticActualZip()).toString(
          'base64',
        ),
      },
    );
    if (migration?.id) {
      await measure(
        migrationClient,
        'Actual Budget migration commit',
        `/api/import/migration/${migration.id}/commit`,
        {},
      );
    }

    const checkPool = new pg.Pool({ connectionString: url.toString() });
    try {
      const readiness = await client.send('/health/ready');
      assert(readiness.response.status === 200, 'Worker is not ready');
      const pending = await client.send('/api/import/preview', {
        accountId: account.id,
        parser: 'csv',
        contents: 'Date,Amount,Description\n2026-12-23,-12.00,Worker pending\n',
        mapping,
      });
      assert(pending.response.status === 200, 'Pending import failed');
      assert(
        (
          await checkPool.query(
            'SELECT count(*)::int AS count FROM temporary_files',
          )
        ).rows[0].count === 1,
        'Pending import was not stored in PostgreSQL',
      );

      const before = await checkPool.query(
        `SELECT (SELECT count(*) FROM ledger_transaction)::int AS transactions,
                (SELECT count(*) FROM journal_entry)::int AS journals,
                (SELECT count(*) FROM posting)::int AS postings`,
      );
      await checkPool.query(`
        CREATE FUNCTION fail_worker_posting() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Synthetic posting failure'; END;
        $$;
        CREATE TRIGGER fail_worker_posting BEFORE INSERT ON posting
        FOR EACH ROW EXECUTE FUNCTION fail_worker_posting();
      `);
      try {
        const failed = await client.send('/api/ledger/transactions', {
          date: '2026-12-23',
          kind: 'expense',
          accountId: account.id,
          amountMinor: 100,
          currency: 'LKR',
        });
        assert(!failed.response.ok, 'Failed posting unexpectedly succeeded');
        const after = await checkPool.query(
          `SELECT (SELECT count(*) FROM ledger_transaction)::int AS transactions,
                  (SELECT count(*) FROM journal_entry)::int AS journals,
                  (SELECT count(*) FROM posting)::int AS postings`,
        );
        assert(
          JSON.stringify(after.rows) === JSON.stringify(before.rows),
          'Failed posting did not roll back',
        );
      } finally {
        await checkPool.query(`
          DROP TRIGGER fail_worker_posting ON posting;
          DROP FUNCTION fail_worker_posting();
        `);
      }
      for (const result of results) {
        if (result.operation.startsWith('Actual Budget')) continue;
        assert(
          result.ok,
          `${result.operation}: ${result.error ?? result.status}`,
        );
      }
    } finally {
      await checkPool.end();
    }

    const diagnosticResponse = await client.send('/__check/diagnostics', {
      actual: Buffer.from(writeSyntheticActualZip()).toString('base64'),
    });
    const diagnostics = JSON.parse(
      diagnosticResponse.bytes.toString(),
    ) as Record<string, string>;
    const output = JSON.stringify(
      { bundle: sizes, results, diagnostics },
      null,
      2,
    );
    console.log(output);
    if (process.env.MONVRA_CHECK_OUTPUT) {
      writeFileSync(process.env.MONVRA_CHECK_OUTPUT, output + '\n');
    }
  } finally {
    try {
      await runtime?.dispose();
    } finally {
      try {
        if (created) {
          await admin.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
        }
      } finally {
        await admin.end().catch(() => undefined);
        rmSync(temporary, { recursive: true, force: true });
      }
    }
  }
}

await main();
