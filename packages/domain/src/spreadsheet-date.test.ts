import { expect, test } from 'vitest';
import { parseSpreadsheetSerialDate } from './spreadsheet-date.js';

test('converts a documented 1900-epoch serial to an ISO date', () => {
  expect(parseSpreadsheetSerialDate({ serial: 1, epoch: '1900' })).toBe(
    '1900-01-01',
  );
  expect(parseSpreadsheetSerialDate({ serial: 42785, epoch: '1900' })).toBe(
    '2017-02-19',
  );
  expect(parseSpreadsheetSerialDate({ serial: 46379, epoch: '1900' })).toBe(
    '2026-12-23',
  );
});

test('converts a 1904-epoch serial with the 1904 epoch', () => {
  expect(parseSpreadsheetSerialDate({ serial: 0, epoch: '1904' })).toBe(
    '1904-01-01',
  );
  expect(parseSpreadsheetSerialDate({ serial: 44917, epoch: '1904' })).toBe(
    '2026-12-23',
  );
});

test('uses the integer day when a serial includes a time fraction', () => {
  expect(parseSpreadsheetSerialDate({ serial: 46379.75, epoch: '1900' })).toBe(
    '2026-12-23',
  );
});

test('fails closed for an unreadable serial and invents no date', () => {
  expect(parseSpreadsheetSerialDate({ serial: 60, epoch: '1900' })).toBeNull();
  expect(parseSpreadsheetSerialDate({ serial: 0, epoch: '1900' })).toBeNull();
  expect(parseSpreadsheetSerialDate({ serial: -1, epoch: '1904' })).toBeNull();
  expect(
    parseSpreadsheetSerialDate({ serial: Number.NaN, epoch: '1900' }),
  ).toBeNull();
});
