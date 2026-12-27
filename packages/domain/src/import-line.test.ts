import { expect, test } from 'vitest';
import {
  fingerprintImportLine,
  parseSignedMajorToMinor,
  parseStatementDate,
} from './import-line.js';

test('parses a signed decimal amount into integer minor units', () => {
  expect(parseSignedMajorToMinor('25.00', 'LKR')).toBe(2500);
  expect(parseSignedMajorToMinor('-25.00', 'LKR')).toBe(-2500);
  expect(parseSignedMajorToMinor('25', 'JPY')).toBe(25);
});

test('rejects a float amount, leftover fractional digits, and zero', () => {
  expect(() => parseSignedMajorToMinor('25.001', 'LKR')).toThrow(
    /integer minor units/i,
  );
  expect(() => parseSignedMajorToMinor('25.0.0', 'LKR')).toThrow(
    /integer minor units/i,
  );
  expect(() => parseSignedMajorToMinor('0.00', 'LKR')).toThrow(/nonzero/i);
  expect(() => parseSignedMajorToMinor('abc', 'LKR')).toThrow(
    /integer minor units/i,
  );
});

test('parses an ISO statement date and rejects an unreadable date', () => {
  expect(parseStatementDate('2026-12-23')).toBe('2026-12-23');
  expect(() => parseStatementDate('23/13/2026')).toThrow(/date/i);
  expect(() => parseStatementDate('not-a-date')).toThrow(/date/i);
});

test('fingerprints are stable for the same account, date, amount, currency, and description', async () => {
  const first = await fingerprintImportLine({
    accountId: 'acct-cash',
    postedOn: '2026-12-23',
    amountMinor: -2500,
    currency: 'LKR',
    description: '  Market   Stall ',
  });
  const second = await fingerprintImportLine({
    accountId: 'acct-cash',
    postedOn: '2026-12-23',
    amountMinor: -2500,
    currency: 'LKR',
    description: 'market stall',
  });
  const otherAccount = await fingerprintImportLine({
    accountId: 'acct-bank',
    postedOn: '2026-12-23',
    amountMinor: -2500,
    currency: 'LKR',
    description: 'market stall',
  });

  expect(first).toBe(second);
  expect(first).toMatch(/^[a-f0-9]{64}$/);
  expect(otherAccount).not.toBe(first);
});
