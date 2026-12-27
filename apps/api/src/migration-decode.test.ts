import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import {
  decodeActualZip,
  decodeFireflyFiles,
  MAX_MIGRATION_BYTES,
} from './migration-decode.js';
import { writeSyntheticActualZip } from './migration-fixture.js';

test('decodes a synthetic LKR Actual zip into extracted rows', () => {
  const rows = decodeActualZip(writeSyntheticActualZip(), 'LKR');
  expect(rows.defaultCurrency).toBe('LKR');
  expect(rows.accounts).toEqual([
    expect.objectContaining({ id: 'acct-cash', name: 'Cash tin' }),
  ]);
  expect(rows.transactions).toEqual([
    expect.objectContaining({
      id: 'txn-1',
      date: 20261223,
      amountTimes100: -2500,
    }),
  ]);
  expect(rows.rules).toEqual([
    expect.objectContaining({ id: 'rule-1', name: 'Auto food' }),
  ]);
});

test('fails closed when an Actual zip is incomplete, encrypted, or oversized', () => {
  const incomplete = zipSync({
    'metadata.json': strToU8(JSON.stringify({ defaultCurrencyCode: 'LKR' })),
  });
  expect(() => decodeActualZip(incomplete, 'LKR')).toThrow();

  const encrypted = Uint8Array.from(writeSyntheticActualZip());
  encrypted[6] = (encrypted[6] ?? 0) | 0x01;
  expect(() => decodeActualZip(encrypted, 'LKR')).toThrow();

  expect(() =>
    decodeActualZip(new Uint8Array(MAX_MIGRATION_BYTES + 1), 'LKR'),
  ).toThrow();
});

test('decodes a Firefly transactions CSV and optional companions', () => {
  const decoded = decodeFireflyFiles(
    [
      {
        name: 'transactions.csv',
        contents:
          'type,currency_code,amount,date,description,source_name,source_type,destination_name,destination_type,category,budget,bill,tags,notes\nWithdrawal,LKR,-25.00,2026-12-23T10:00:00+05:30,Market,Cash tin,Asset account,Market,Expense account,Food,,,,\n',
      },
    ],
    'LKR',
  );
  expect(decoded.transactions).toHaveLength(1);
  expect(decoded.transactions[0]?.description).toBe('Market');
  expect(decoded.budgets).toBeUndefined();
});
