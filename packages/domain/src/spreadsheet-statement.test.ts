import { expect, test } from 'vitest';
import { parseMappedSpreadsheet } from './spreadsheet-statement.js';

const mapping = {
  date: 'Date',
  amount: 'Amount',
  description: 'Description',
};

test('maps a LKR sheet row onto integer statement lines', () => {
  const lines = parseMappedSpreadsheet(
    {
      headers: ['Date', 'Amount', 'Description'],
      rows: [
        [
          { kind: 'text', text: '2026-12-23' },
          { kind: 'text', text: '-25.00' },
          { kind: 'text', text: 'Market' },
        ],
        [
          { kind: 'number', value: 46379 },
          { kind: 'number', value: 100 },
          { kind: 'text', text: 'Salary' },
        ],
      ],
    },
    mapping,
    'LKR',
    '1900',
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
      postedOn: '2026-12-23',
      amountMinor: 10000,
      currency: 'LKR',
      description: 'Salary',
      sourceRow: 3,
    },
  ]);
});

test('uses a cached formula value and fails closed without one', () => {
  const lines = parseMappedSpreadsheet(
    {
      headers: ['Date', 'Amount', 'Description'],
      rows: [
        [
          { kind: 'text', text: '2026-12-23' },
          {
            kind: 'formula',
            cached: { kind: 'text', text: '-25.00' },
          },
          { kind: 'text', text: 'Market' },
        ],
      ],
    },
    mapping,
    'LKR',
    '1900',
  );

  expect(lines[0]?.amountMinor).toBe(-2500);

  expect(() =>
    parseMappedSpreadsheet(
      {
        headers: ['Date', 'Amount', 'Description'],
        rows: [
          [
            { kind: 'text', text: '2026-12-23' },
            { kind: 'formula', cached: null },
            { kind: 'text', text: 'Market' },
          ],
        ],
      },
      mapping,
      'LKR',
      '1900',
    ),
  ).toThrow(/formula/i);
});

test('fails closed when a mapped column or amount is unreadable', () => {
  expect(() =>
    parseMappedSpreadsheet(
      {
        headers: ['Date', 'Amount', 'Description'],
        rows: [
          [
            { kind: 'text', text: '2026-12-23' },
            { kind: 'text', text: '-25.00' },
            { kind: 'text', text: 'Market' },
          ],
        ],
      },
      { date: 'Posted', amount: 'Amount', description: 'Description' },
      'LKR',
      '1900',
    ),
  ).toThrow(/column/i);

  expect(() =>
    parseMappedSpreadsheet(
      {
        headers: ['Date', 'Amount', 'Description'],
        rows: [
          [
            { kind: 'text', text: '2026-12-23' },
            { kind: 'text', text: 'abc' },
            { kind: 'text', text: 'Market' },
          ],
        ],
      },
      mapping,
      'LKR',
      '1900',
    ),
  ).toThrow(/integer minor units/i);
});
