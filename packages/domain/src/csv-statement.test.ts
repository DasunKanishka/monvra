import { expect, test } from 'vitest';
import { parseMappedCsv } from './csv-statement.js';

test('parses a mapped CSV into statement lines with integer amounts', () => {
  const lines = parseMappedCsv(
    'Date,Amount,Description\n2026-12-23,-25.00,Market\n2026-12-24,100.00,Salary\n',
    { date: 'Date', amount: 'Amount', description: 'Description' },
    'LKR',
  );

  expect(lines).toEqual([
    {
      postedOn: '2026-12-23',
      amountMinor: -2500,
      currency: 'LKR',
      description: 'Market',
      sourceRow: 2,
    },
    {
      postedOn: '2026-12-24',
      amountMinor: 10000,
      currency: 'LKR',
      description: 'Salary',
      sourceRow: 3,
    },
  ]);
});

test('imports a second CSV layout when that file has its own map', () => {
  const lines = parseMappedCsv(
    'Txn Date,Narration,Value\n2026-12-24,Salary,100.00\n',
    { date: 'Txn Date', amount: 'Value', description: 'Narration' },
    'LKR',
  );

  expect(lines).toEqual([
    {
      postedOn: '2026-12-24',
      amountMinor: 10000,
      currency: 'LKR',
      description: 'Salary',
      sourceRow: 2,
    },
  ]);
});

test('fails closed when the map, column, or cell cannot be read', () => {
  expect(() =>
    parseMappedCsv(
      'Date,Amount,Description\n2026-12-23,-25.00,Market\n',
      { date: '', amount: 'Amount', description: 'Description' },
      'LKR',
    ),
  ).toThrow(/map/i);
  expect(() =>
    parseMappedCsv(
      'Date,Amount,Description\n2026-12-23,-25.00,Market\n',
      { date: 'Posted', amount: 'Amount', description: 'Description' },
      'LKR',
    ),
  ).toThrow(/column/i);
  expect(() =>
    parseMappedCsv(
      'Date,Amount,Description\n2026-12-23,,Market\n',
      { date: 'Date', amount: 'Amount', description: 'Description' },
      'LKR',
    ),
  ).toThrow(/amount/i);
});
