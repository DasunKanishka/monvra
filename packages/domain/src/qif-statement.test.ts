import { expect, test } from 'vitest';
import { parseQifStatement } from './qif-statement.js';

const qif = `!Type:Bank
D2026-12-23
T-25.00
PMarket
^
D2026-12-24
T100.00
PSalary
^
`;

test('parses a synthetic QIF file into dated statement lines', () => {
  expect(parseQifStatement(qif, 'LKR')).toEqual([
    {
      postedOn: '2026-12-23',
      amountMinor: -2500,
      currency: 'LKR',
      description: 'Market',
      sourceRow: 1,
    },
    {
      postedOn: '2026-12-24',
      amountMinor: 10000,
      currency: 'LKR',
      description: 'Salary',
      sourceRow: 2,
    },
  ]);
});

test('fails closed when a required QIF field is missing', () => {
  expect(() =>
    parseQifStatement('!Type:Bank\nD2026-12-23\nPMarket\n^\n', 'LKR'),
  ).toThrow(/amount/i);
});
