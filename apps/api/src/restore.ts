import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { POSTGRES_MIGRATIONS } from '@monvra/infra-db';
import pg from 'pg';
import {
  BackupError,
  decryptBackupFile,
  operatorDatabaseUrl,
  parseBackupKey,
  postgresToolEnvironment,
} from './backup.js';

const RESTORE_LOCK = 8605007;

function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function decodeCopy(value: string): string | null {
  if (value === '\\N') return null;
  return value.replace(
    /\\([0-7]{1,3}|x[0-9a-fA-F]{1,2}|.)/g,
    (_match, escaped: string) => {
      if (/^[0-7]/.test(escaped)) {
        return String.fromCharCode(parseInt(escaped, 8));
      }
      if (escaped.startsWith('x') && escaped.length > 1) {
        return String.fromCharCode(parseInt(escaped.slice(1), 16));
      }
      const controls: Record<string, string> = {
        n: '\n',
        r: '\r',
        t: '\t',
        b: '\b',
        f: '\f',
        v: '\v',
      };
      return controls[escaped] ?? escaped;
    },
  );
}

async function runProcess(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  input: Readable,
  outputPath?: string,
): Promise<void> {
  const child = spawn(command, args, {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stderr.resume();
  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', () =>
      reject(new BackupError(`Could not start ${command} for restore`)),
    );
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new BackupError(`Database restore failed during ${command}`));
    });
  });
  void exited.catch(() => undefined);

  const output = outputPath
    ? pipeline(
        child.stdout,
        createWriteStream(outputPath, { flags: 'wx', mode: 0o600 }),
      )
    : new Promise<void>((resolve) => {
        child.stdout.resume();
        child.stdout.once('end', resolve);
        child.stdout.once('close', resolve);
      });
  const sending = pipeline(input, child.stdin);
  try {
    await Promise.all([sending, output, exited]);
  } catch (error) {
    child.kill('SIGTERM');
    await Promise.allSettled([sending, output, exited]);
    if (error instanceof BackupError) throw error;
    throw new BackupError(`Database restore failed during ${command}`);
  }
}

type ExpectedData = {
  counts: Record<string, string>;
  balances: Array<{ account: string; currency: string; balance: string }>;
};

async function readExpectedData(path: string): Promise<ExpectedData> {
  const counts: Record<string, number> = Object.create(null) as Record<
    string,
    number
  >;
  const journals = new Set<string>();
  const postings: Array<{
    journal: string;
    account: string;
    currency: string;
    amount: bigint;
  }> = [];
  let current: string | null = null;
  let columns: string[] = [];
  const lines = createInterface({
    input: createReadStream(path),
    crlfDelay: Infinity,
  });
  try {
    for await (const line of lines) {
      if (current !== null) {
        if (line === '\\.') {
          current = null;
          continue;
        }
        counts[current] = (counts[current] ?? 0) + 1;
        if (
          current === 'public.journal_entry' ||
          current === 'public.posting'
        ) {
          const values = line.split('\t');
          const get = (column: string) =>
            decodeCopy(values[columns.indexOf(column)] ?? '\\N');
          if (current === 'public.journal_entry') {
            if (get('status') === 'posted') journals.add(get('id')!);
          } else {
            const amount = BigInt(get('amountMinor')!);
            postings.push({
              journal: get('journalId')!,
              account: get('ledgerAccountId')!,
              currency: get('currency')!,
              amount: get('direction') === 'debit' ? amount : -amount,
            });
          }
        }
        continue;
      }
      const copy = /^COPY (.+?) \((.*)\) FROM stdin;$/.exec(line);
      if (copy) {
        current = copy[1]!;
        columns = copy[2]!
          .split(', ')
          .map((column) => column.replace(/^"|"$/g, ''));
        counts[current] ??= 0;
      }
    }
  } finally {
    lines.close();
  }
  if (current !== null) throw new BackupError('Restore data is incomplete');

  const balances = new Map<
    string,
    { account: string; currency: string; balance: bigint }
  >();
  for (const posting of postings) {
    if (!journals.has(posting.journal)) continue;
    const id = JSON.stringify([posting.account, posting.currency]);
    const existing = balances.get(id);
    if (existing) existing.balance += posting.amount;
    else {
      balances.set(id, {
        account: posting.account,
        currency: posting.currency,
        balance: posting.amount,
      });
    }
  }
  for (const table of ['public.session', 'public.verification']) {
    if (table in counts) counts[table] = 0;
  }
  return {
    counts: Object.fromEntries(
      Object.entries(counts).map(([table, count]) => [table, String(count)]),
    ),
    balances: [...balances.values()].map((balance) => ({
      ...balance,
      balance: balance.balance.toString(),
    })),
  };
}

function verificationSql(expected: ExpectedData, migrations: string[]): string {
  const body = `
DECLARE
  item record;
  fk record;
  actual_count bigint;
  matches text;
  present text;
  bad boolean;
BEGIN
  SELECT count(*) INTO actual_count
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');
  IF actual_count <> ${Object.keys(expected.counts).length} THEN
    RAISE EXCEPTION 'Restored table count mismatch';
  END IF;

  FOR item IN
    SELECT key, value FROM jsonb_each_text(${literal(JSON.stringify(expected.counts))}::jsonb)
  LOOP
    EXECUTE format('SELECT count(*) FROM %s', item.key) INTO actual_count;
    IF actual_count::text <> item.value THEN
      RAISE EXCEPTION 'Restored table count mismatch';
    END IF;
  END LOOP;

  IF (SELECT COALESCE(jsonb_agg(id ORDER BY id), '[]'::jsonb)
      FROM public.schema_migrations) <> ${literal(JSON.stringify(migrations))}::jsonb THEN
    RAISE EXCEPTION 'Restored schema mismatch';
  END IF;

  FOR fk IN
    SELECT c.conrelid, c.confrelid, c.conkey, c.confkey, c.convalidated
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.contype = 'f' AND n.nspname = 'public'
  LOOP
    SELECT
      string_agg(format('p.%I = c.%I', pa.attname, ca.attname), ' AND '),
      string_agg(format('c.%I IS NOT NULL', ca.attname), ' AND ')
    INTO matches, present
    FROM generate_subscripts(fk.conkey, 1) AS i
    JOIN pg_attribute ca
      ON ca.attrelid = fk.conrelid AND ca.attnum = fk.conkey[i]
    JOIN pg_attribute pa
      ON pa.attrelid = fk.confrelid AND pa.attnum = fk.confkey[i];
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM %s c WHERE %s AND NOT EXISTS (SELECT 1 FROM %s p WHERE %s))',
      fk.conrelid::regclass, present, fk.confrelid::regclass, matches
    ) INTO bad;
    IF bad OR NOT fk.convalidated THEN
      RAISE EXCEPTION 'Restored foreign keys are invalid';
    END IF;
  END LOOP;

  ${
    migrations.includes('0005_ledger')
      ? `
  IF EXISTS (
    SELECT 1 FROM public.journal_entry j
    JOIN public.posting p ON p."journalId" = j.id
    WHERE j.status IN ('posted', 'reversed')
    GROUP BY j.id, p.currency
    HAVING SUM(CASE WHEN p.direction = 'debit'
                    THEN p."amountMinor" ELSE -p."amountMinor" END) <> 0
  ) OR EXISTS (
    SELECT 1 FROM public.journal_entry j
    WHERE j.status IN ('posted', 'reversed')
      AND NOT EXISTS (SELECT 1 FROM public.posting p WHERE p."journalId" = j.id)
  ) THEN
    RAISE EXCEPTION 'Restored journals are unbalanced';
  END IF;

  WITH expected AS (
    SELECT * FROM jsonb_to_recordset(${literal(JSON.stringify(expected.balances))}::jsonb)
      AS e(account text, currency text, balance text)
  ), actual AS (
    SELECT p."ledgerAccountId" AS account, p.currency,
      SUM(CASE WHEN p.direction = 'debit'
               THEN p."amountMinor" ELSE -p."amountMinor" END)::text AS balance
    FROM public.posting p
    JOIN public.journal_entry j ON j.id = p."journalId"
    WHERE j.status = 'posted'
    GROUP BY p."ledgerAccountId", p.currency
  )
  SELECT EXISTS (
    (SELECT account, currency, balance FROM expected
     EXCEPT SELECT account, currency, balance FROM actual)
    UNION ALL
    (SELECT account, currency, balance FROM actual
     EXCEPT SELECT account, currency, balance FROM expected)
  ) INTO bad;
  IF bad THEN
    RAISE EXCEPTION 'Restored account balances mismatch';
  END IF;
  `
      : ''
  }
END;
`;
  let tag = `$restore_${randomBytes(8).toString('hex')}$`;
  while (body.includes(tag))
    tag = `$restore_${randomBytes(8).toString('hex')}$`;
  return `DO ${tag}\n${body}\n${tag};\n`;
}

function sameDatabaseUrl(a: string, b: string): boolean {
  const normalize = (value: string) => {
    const url = new URL(value);
    let host = url.hostname.toLowerCase();
    if (['localhost', '127.0.0.1', '[::1]'].includes(host)) host = 'loopback';
    return `${host}:${url.port || '5432'}/${decodeURIComponent(url.pathname.slice(1))}`;
  };
  return normalize(a) === normalize(b);
}

async function assertEmpty(client: pg.Client): Promise<void> {
  const result = await client.query<{ occupied: boolean }>(`
    SELECT (
      EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      ) OR EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      ) OR EXISTS (
        SELECT 1 FROM pg_namespace n
        WHERE n.nspname NOT IN ('public', 'information_schema')
          AND n.nspname !~ '^pg_'
      ) OR EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      ) OR EXISTS (SELECT 1 FROM pg_largeobject_metadata)
    ) AS occupied
  `);
  if (result.rows[0]?.occupied !== false) {
    throw new BackupError('Restore target must be an empty database');
  }
}

export async function restoreBackup(
  env: NodeJS.ProcessEnv,
  backupPath: string,
): Promise<{ tables: number }> {
  parseBackupKey(env.MONVRA_BACKUP_KEY, env.BETTER_AUTH_SECRET);
  const liveUrl = operatorDatabaseUrl(env);
  const targetUrl = operatorDatabaseUrl(env, 'MONVRA_RESTORE_DATABASE_URL');
  if (sameDatabaseUrl(liveUrl, targetUrl)) {
    throw new BackupError('Restore cannot write to the live database');
  }

  const directory = await mkdtemp(join(tmpdir(), 'monvra-restore-'));
  let target: pg.Client | null = null;
  try {
    await chmod(directory, 0o700);
    const dump = join(directory, 'database.dump');
    const sql = join(directory, 'database.sql');
    const file = await open(dump, 'wx', 0o600);
    let metadata;
    try {
      metadata = await decryptBackupFile(
        backupPath,
        env.MONVRA_BACKUP_KEY!,
        async (chunk) => {
          await file.writeFile(chunk);
        },
      );
    } finally {
      await file.close();
    }

    const known = POSTGRES_MIGRATIONS.map((migration) => migration.id);
    if (
      metadata.migrations.length < 2 ||
      metadata.migrations.some((id, index) => id !== known[index])
    ) {
      throw new BackupError('Backup schema is incompatible with this version');
    }

    const toolEnv = postgresToolEnvironment(targetUrl, env);
    await runProcess(
      'pg_restore',
      ['--no-owner', '--no-acl', '--exit-on-error', '--file=-'],
      toolEnv,
      createReadStream(dump),
      sql,
    );
    const expected = await readExpectedData(sql);
    let restoredBackupStatus = '';
    if (metadata.migrations.includes('0020_backup_status')) {
      const createdAt = new Date(metadata.createdAt);
      if (Number.isNaN(createdAt.getTime())) {
        throw new BackupError('Incompatible backup format');
      }
      const timestamp = literal(createdAt.toISOString());
      // The snapshot predates recording this backup's successful completion.
      restoredBackupStatus =
        `INSERT INTO public.backup_status (id, "lastAttemptAt", "lastOutcome", "lastSuccessAt")\n` +
        `VALUES (1, ${timestamp}, 'success', ${timestamp})\n` +
        `ON CONFLICT (id) DO UPDATE SET "lastAttemptAt" = EXCLUDED."lastAttemptAt",\n` +
        `  "lastOutcome" = EXCLUDED."lastOutcome", "lastSuccessAt" = EXCLUDED."lastSuccessAt";\n`;
      expected.counts['public.backup_status'] = '1';
    }

    target = new pg.Client({ connectionString: targetUrl });
    try {
      await target.connect();
    } catch {
      target = null;
      throw new BackupError('Could not connect to the restore target database');
    }
    const locked = await target.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [RESTORE_LOCK],
    );
    if (!locked.rows[0]?.locked) {
      throw new BackupError('Another restore is using the target database');
    }

    const live = new pg.Client({
      connectionString: liveUrl,
      connectionTimeoutMillis: 5000,
    });
    let liveConnected = false;
    try {
      await live.connect();
      liveConnected = true;
    } catch {
      // The live host may have been lost; URL checks still prevent restoring over it.
    }
    try {
      if (liveConnected) {
        const probe = randomBytes(4).readUInt32BE() & 0x7fffffff;
        await live.query('SELECT pg_advisory_lock($1, $2)', [8605008, probe]);
        const separate = await target.query<{ separate: boolean }>(
          'SELECT pg_try_advisory_lock($1, $2) AS separate',
          [8605008, probe],
        );
        if (!separate.rows[0]?.separate) {
          throw new BackupError('Restore cannot write to the live database');
        }
        await target.query('SELECT pg_advisory_unlock($1, $2)', [
          8605008,
          probe,
        ]);
      }
    } finally {
      await live.end();
    }

    await assertEmpty(target);
    const verification = verificationSql(expected, metadata.migrations);
    async function* script() {
      yield Buffer.from('BEGIN;\n');
      for await (const chunk of createReadStream(sql)) yield chunk as Buffer;
      yield Buffer.from(
        '\nDELETE FROM public.session;\nDELETE FROM public.verification;\n' +
          restoredBackupStatus +
          verification +
          '\nCOMMIT;\n',
      );
    }
    await runProcess(
      'psql',
      ['-X', '-q', '-v', 'ON_ERROR_STOP=1'],
      toolEnv,
      Readable.from(script()),
    );
    return { tables: Object.keys(expected.counts).length };
  } finally {
    try {
      await target?.end();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
