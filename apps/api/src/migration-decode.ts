import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync } from 'fflate';
import type {
  ActualExportRows,
  FireflyExportRows,
  FireflyTransactionRow,
} from '@monvra/domain';

export const MAX_MIGRATION_BYTES = 8 * 1024 * 1024;
export const MAX_MIGRATION_BASE64_CHARS = 11_184_812;
export const MAX_FIREFLY_CSV_CHARS = 512_000;

export type FireflyFilePart = {
  name: string;
  contents: string;
};

function asBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function asInteger(value: unknown): number {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'bigint') {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Migration field is invalid');
  }
  return parsed;
}

function tableExists(database: DatabaseSync, name: string): boolean {
  const row = database
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1`,
    )
    .get(name) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function columnNames(database: DatabaseSync, table: string): Set<string> {
  const rows = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  return new Set(rows.map((row) => row.name));
}

function pick(columns: Set<string>, candidates: string[]): string | undefined {
  return candidates.find((name) => columns.has(name));
}

function zipLooksEncrypted(bytes: Uint8Array): boolean {
  if (bytes.length < 8) {
    return false;
  }
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let index = 0; index < view.length - 8; index += 1) {
    const signature = view.readUInt32LE(index);
    if (signature === 0x04034b50 || signature === 0x02014b50) {
      const flags = view.readUInt16LE(
        index + (signature === 0x04034b50 ? 6 : 8),
      );
      if ((flags & 0x01) === 0x01) {
        return true;
      }
    }
  }
  return false;
}

function basename(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] ?? path;
}

export function decodeActualZip(
  bytes: Uint8Array,
  fallbackCurrency: string,
): ActualExportRows {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_MIGRATION_BYTES) {
    throw new Error('Migration upload is invalid');
  }
  if (zipLooksEncrypted(bytes)) {
    throw new Error('Migration upload is invalid');
  }

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, {
      filter(file) {
        if (file.originalSize > MAX_MIGRATION_BYTES) {
          throw new Error('Migration upload is invalid');
        }
        return true;
      },
    });
  } catch {
    throw new Error('Migration upload is invalid');
  }

  const entries = Object.entries(extracted);
  const sqlite = entries.find(([name]) => basename(name) === 'db.sqlite');
  const metadata = entries.find(([name]) => basename(name) === 'metadata.json');
  if (!sqlite || !metadata) {
    throw new Error('Migration upload is invalid');
  }

  let defaultCurrency: string | null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(metadata[1])) as {
      defaultCurrencyCode?: unknown;
    };
    defaultCurrency =
      typeof parsed.defaultCurrencyCode === 'string' &&
      parsed.defaultCurrencyCode.trim()
        ? parsed.defaultCurrencyCode.trim()
        : null;
  } catch {
    throw new Error('Migration upload is invalid');
  }

  const directory = mkdtempSync(join(tmpdir(), 'monvra-actual-db-'));
  const dbPath = join(directory, 'db.sqlite');
  writeFileSync(dbPath, sqlite[1]);
  const database = new DatabaseSync(dbPath, { readOnly: true });
  try {
    if (
      !tableExists(database, 'accounts') ||
      !tableExists(database, 'transactions')
    ) {
      throw new Error('Migration upload is invalid');
    }

    const accountColumns = columnNames(database, 'accounts');
    const accounts = (
      database.prepare('SELECT * FROM accounts').all() as Array<
        Record<string, unknown>
      >
    ).map((row) => ({
      id: asText(row.id),
      name: asText(row.name),
      type: accountColumns.has('type') ? asText(row.type) || null : null,
      closed: asBoolean(row.closed),
      tombstone: asBoolean(row.tombstone),
    }));

    const categories = tableExists(database, 'categories')
      ? (
          database.prepare('SELECT * FROM categories').all() as Array<
            Record<string, unknown>
          >
        ).map((row) => ({
          id: asText(row.id),
          name: asText(row.name),
          isIncome: asBoolean(row.is_income ?? row.isIncome),
          tombstone: asBoolean(row.tombstone),
        }))
      : [];

    const payees = tableExists(database, 'payees')
      ? (
          database.prepare('SELECT * FROM payees').all() as Array<
            Record<string, unknown>
          >
        ).map((row) => ({
          id: asText(row.id),
          name: asText(row.name),
          tombstone: asBoolean(row.tombstone),
        }))
      : [];

    const txnColumns = columnNames(database, 'transactions');
    const accountCol =
      pick(txnColumns, ['acct', 'account', 'accountId']) ?? 'acct';
    const transferCol =
      pick(txnColumns, ['transferred_id', 'transfer_id', 'transferId']) ??
      'transferred_id';
    const parentCol =
      pick(txnColumns, ['parent_id', 'parentId']) ?? 'parent_id';
    const startingCol = pick(txnColumns, [
      'starting_balance_flag',
      'starting_balance',
      'startingBalance',
    ]);
    const payeeById = new Map(payees.map((payee) => [payee.id, payee.name]));
    const transactions = (
      database.prepare('SELECT * FROM transactions').all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payeeId = asText(row.payee) || null;
      const startingBalance =
        (startingCol ? asBoolean(row[startingCol]) : false) ||
        (payeeId ? payeeById.get(payeeId) === 'Starting Balance' : false);
      return {
        id: asText(row.id),
        date: asInteger(row.date),
        accountId: asText(row[accountCol]),
        amountTimes100: asInteger(row.amount),
        categoryId: asText(row.category) || null,
        payeeId,
        notes: asText(row.notes),
        transferId: asText(row[transferCol]) || null,
        parentId: asText(row[parentCol]) || null,
        isParent: asBoolean(row.isParent ?? row.is_parent),
        isChild: asBoolean(row.isChild ?? row.is_child),
        startingBalance,
        cleared: asBoolean(row.cleared),
        reconciled: asBoolean(row.reconciled),
        tombstone: asBoolean(row.tombstone),
      };
    });

    const budgets = tableExists(database, 'zero_budgets')
      ? (
          database.prepare('SELECT * FROM zero_budgets').all() as Array<
            Record<string, unknown>
          >
        ).map((row) => {
          const monthValue = row.month;
          const month =
            typeof monthValue === 'number' || typeof monthValue === 'bigint'
              ? String(asInteger(monthValue)).replace(
                  /^(\d{4})(\d{2})$/,
                  '$1-$2',
                )
              : asText(monthValue);
          return {
            month,
            categoryId: asText(row.category ?? row.categoryId),
            amountTimes100: asInteger(row.amount),
          };
        })
      : [];

    const tags = tableExists(database, 'tags')
      ? (
          database.prepare('SELECT * FROM tags').all() as Array<
            Record<string, unknown>
          >
        ).map((row) => ({
          id: asText(row.id),
          name: asText(row.tag ?? row.name),
          tombstone: asBoolean(row.tombstone),
        }))
      : [];

    const rules = tableExists(database, 'rules')
      ? (
          database.prepare('SELECT * FROM rules').all() as Array<
            Record<string, unknown>
          >
        ).map((row) => ({
          id: asText(row.id),
          name: asText(row.name) || asText(row.id),
        }))
      : [];

    const schedules = tableExists(database, 'schedules')
      ? (
          database.prepare('SELECT * FROM schedules').all() as Array<
            Record<string, unknown>
          >
        ).map((row) => ({
          id: asText(row.id),
          name: asText(row.name) || asText(row.id),
        }))
      : [];

    return {
      defaultCurrency,
      fallbackCurrency,
      accounts,
      categories,
      payees,
      transactions,
      budgets,
      tags,
      rules,
      schedules,
    };
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

function parseCsv(contents: string): Array<Record<string, string>> {
  const text = contents.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let current = '';
  let row: string[] = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += character;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === ',') {
      row.push(current);
      current = '';
      continue;
    }
    if (character === '\n') {
      row.push(current);
      if (row.some((cell) => cell.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      current = '';
      continue;
    }
    if (character !== '\r') {
      current += character;
    }
  }
  row.push(current);
  if (row.some((cell) => cell.trim() !== '')) {
    rows.push(row);
  }
  if (rows.length === 0) {
    return [];
  }
  const headers = rows[0]!.map((header) => header.trim());
  return rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (cells[index] ?? '').trim();
    });
    return record;
  });
}

function field(row: Record<string, string>, names: string[]): string {
  for (const name of names) {
    if (row[name] !== undefined) {
      return row[name] ?? '';
    }
    const match = Object.keys(row).find(
      (key) => key.toLowerCase() === name.toLowerCase(),
    );
    if (match) {
      return row[match] ?? '';
    }
  }
  return '';
}

function fileKind(name: string): string {
  const lower = basename(name).toLowerCase();
  if (lower.includes('transaction')) {
    return 'transactions';
  }
  if (lower.includes('account')) {
    return 'accounts';
  }
  if (lower.includes('categor')) {
    return 'categories';
  }
  if (lower.includes('budget')) {
    return 'budgets';
  }
  if (lower.includes('tag')) {
    return 'tags';
  }
  if (lower.includes('bill')) {
    return 'bills';
  }
  if (lower.includes('pigg')) {
    return 'piggies';
  }
  if (lower.includes('rule')) {
    return 'rules';
  }
  if (lower.includes('recurr')) {
    return 'recurring';
  }
  return lower;
}

export function decodeFireflyFiles(
  files: FireflyFilePart[],
  fallbackCurrency: string,
): FireflyExportRows {
  if (files.length === 0) {
    throw new Error('Migration upload is invalid');
  }
  for (const file of files) {
    if (
      file.contents.length === 0 ||
      file.contents.length > MAX_FIREFLY_CSV_CHARS
    ) {
      throw new Error('Migration upload is invalid');
    }
  }

  const byKind = new Map<string, Array<Record<string, string>>>();
  for (const file of files) {
    byKind.set(fileKind(file.name), parseCsv(file.contents));
  }
  const transactionsCsv = byKind.get('transactions');
  if (!transactionsCsv) {
    throw new Error('Migration upload is invalid');
  }

  const transactions: FireflyTransactionRow[] = transactionsCsv.map((row) => ({
    type: field(row, ['type', 'transaction_type_type', 'transaction_type']),
    currency_code: field(row, ['currency_code']),
    amount: field(row, ['amount']),
    date: field(row, ['date']),
    description: field(row, ['description']),
    source_name: field(row, ['source_name']),
    source_type: field(row, ['source_type']),
    destination_name: field(row, ['destination_name']),
    destination_type: field(row, ['destination_type']),
    category: field(row, ['category']),
    budget: field(row, ['budget']),
    bill: field(row, ['bill']),
    tags: field(row, ['tags']),
    notes: field(row, ['notes']),
  }));

  const accounts = byKind.get('accounts')?.map((row) => ({
    name: field(row, ['name']),
    type: field(row, ['type', 'account_type']),
    currency_code: field(row, ['currency_code']),
    active: field(row, ['active']),
    role: field(row, ['role', 'account_role']),
  }));
  const categories = byKind.get('categories')?.map((row) => ({
    name: field(row, ['name']),
  }));
  const budgets = byKind.get('budgets')?.map((row) => ({
    name: field(row, ['name']),
    start_date: field(row, ['start_date', 'start']),
    end_date: field(row, ['end_date', 'end']),
    currency_code: field(row, ['currency_code']),
    amount: field(row, ['amount', 'auto_budget_amount', 'spent']),
  }));
  const tags = byKind.get('tags')?.map((row) => ({
    tag: field(row, ['tag', 'name']),
  }));
  const bills = byKind.get('bills')?.map((row) => ({
    name: field(row, ['name']),
  }));
  const piggies = byKind.get('piggies')?.map((row) => ({
    name: field(row, ['name']),
  }));
  const rules = byKind.get('rules')?.map((row) => ({
    title: field(row, ['title', 'name']),
  }));
  const recurring = byKind.get('recurring')?.map((row) => ({
    title: field(row, ['title', 'name', 'description']),
  }));

  return {
    fallbackCurrency,
    transactions,
    ...(accounts ? { accounts } : {}),
    ...(categories ? { categories } : {}),
    ...(budgets ? { budgets } : {}),
    ...(tags ? { tags } : {}),
    ...(bills ? { bills } : {}),
    ...(piggies ? { piggies } : {}),
    ...(rules ? { rules } : {}),
    ...(recurring ? { recurring } : {}),
  };
}
