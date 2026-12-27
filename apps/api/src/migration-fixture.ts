import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { strToU8, zipSync } from 'fflate';

export function writeSyntheticActualZip(
  options: { withRule?: boolean } = {},
): Uint8Array {
  const directory = mkdtempSync(join(tmpdir(), 'monvra-actual-'));
  const dbPath = join(directory, 'db.sqlite');
  const database = new DatabaseSync(dbPath);
  database.exec(`
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, name TEXT, type TEXT, closed INTEGER, tombstone INTEGER
    );
    CREATE TABLE categories (
      id TEXT PRIMARY KEY, name TEXT, is_income INTEGER, tombstone INTEGER
    );
    CREATE TABLE payees (
      id TEXT PRIMARY KEY, name TEXT, tombstone INTEGER
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY, date INTEGER, acct TEXT, amount INTEGER, category TEXT,
      payee TEXT, notes TEXT, transferred_id TEXT, parent_id TEXT, isParent INTEGER,
      isChild INTEGER, starting_balance_flag INTEGER, cleared INTEGER, reconciled INTEGER,
      tombstone INTEGER
    );
    CREATE TABLE zero_budgets (
      month INTEGER, category TEXT, amount INTEGER
    );
    CREATE TABLE tags (
      id TEXT PRIMARY KEY, name TEXT, tombstone INTEGER
    );
    CREATE TABLE rules (
      id TEXT PRIMARY KEY, name TEXT
    );
    CREATE TABLE schedules (
      id TEXT PRIMARY KEY, name TEXT
    );
    INSERT INTO accounts VALUES ('acct-cash', 'Cash tin', 'cash', 0, 0);
    INSERT INTO categories VALUES ('cat-food', 'Food', 0, 0);
    INSERT INTO payees VALUES ('payee-market', 'Market', 0);
    INSERT INTO transactions VALUES (
      'txn-1', 20261223, 'acct-cash', -2500, 'cat-food', 'payee-market', '',
      NULL, NULL, 0, 0, 0, 1, 0, 0
    );
    INSERT INTO zero_budgets VALUES (202612, 'cat-food', 10000);
    INSERT INTO tags VALUES ('tag-1', 'groceries', 0);
  `);
  if (options.withRule !== false) {
    database.exec(`INSERT INTO rules VALUES ('rule-1', 'Auto food');`);
  }
  database.close();
  const zip = zipSync({
    'db.sqlite': new Uint8Array(readFileSync(dbPath)),
    'metadata.json': strToU8(
      JSON.stringify({ defaultCurrencyCode: 'LKR', budgetName: 'Household' }),
    ),
  });
  rmSync(directory, { recursive: true, force: true });
  return zip;
}
