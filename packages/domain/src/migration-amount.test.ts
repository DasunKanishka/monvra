import { expect, test } from 'vitest';
import {
  convertActualAmount,
  parseActualDate,
  parseFireflyAmount,
  parseFireflyDate,
} from './migration-amount.js';

test('converts a known Actual YYYYMMDD integer to an ISO date', () => {
  expect(parseActualDate(20261223)).toBe('2026-12-23');
});

test('fails closed for an unreadable Actual date and invents no date', () => {
  expect(parseActualDate(20261301)).toBeNull();
  expect(parseActualDate(20260230)).toBeNull();
  expect(parseActualDate(0)).toBeNull();
});

test('converts an Actual LKR amount stored as times 100 to integer minor units', () => {
  expect(convertActualAmount({ amountTimes100: -2500, currency: 'LKR' })).toBe(
    -2500,
  );
  expect(convertActualAmount({ amountTimes100: 10000, currency: 'LKR' })).toBe(
    10000,
  );
});

test('converts an Actual yen amount stored as times 100 to a zero-decimal minor unit', () => {
  expect(convertActualAmount({ amountTimes100: 150000, currency: 'JPY' })).toBe(
    1500,
  );
});

test('fails closed when an Actual amount cannot become integer minor units', () => {
  expect(
    convertActualAmount({ amountTimes100: 150001, currency: 'JPY' }),
  ).toBeNull();
  expect(
    convertActualAmount({ amountTimes100: 0, currency: 'LKR' }),
  ).toBeNull();
  expect(
    convertActualAmount({ amountTimes100: -2500, currency: 'ZZZ' }),
  ).toBeNull();
});

test('converts a Firefly LKR decimal amount to integer minor units', () => {
  expect(parseFireflyAmount({ amount: '-25.00', currency: 'LKR' })).toBe(-2500);
  expect(parseFireflyAmount({ amount: '100.5', currency: 'LKR' })).toBe(10050);
});

test('fails closed for extra Firefly fraction digits or an unknown currency', () => {
  expect(parseFireflyAmount({ amount: '25.001', currency: 'LKR' })).toBeNull();
  expect(parseFireflyAmount({ amount: '-25.00', currency: 'ZZZ' })).toBeNull();
});

test('keeps the calendar date from a Firefly exported timestamp', () => {
  expect(parseFireflyDate('2026-12-23T18:30:00+05:30')).toBe('2026-12-23');
  expect(parseFireflyDate('2026-12-23')).toBe('2026-12-23');
});

test('fails closed for an unreadable Firefly date and invents no date', () => {
  expect(parseFireflyDate('23/12/2026')).toBeNull();
  expect(parseFireflyDate('')).toBeNull();
});
