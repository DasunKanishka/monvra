import { expect, test } from 'vitest';
import {
  nextDueDate,
  occurrenceDatesUntil,
  parsePlanningDate,
} from './recurrence.js';

test('advances weekly, monthly, and yearly due dates on calendar days', () => {
  expect(nextDueDate('2026-12-24', 'weekly')).toBe('2026-12-31');
  expect(nextDueDate('2026-12-24', 'monthly')).toBe('2027-01-24');
  expect(nextDueDate('2026-12-24', 'yearly')).toBe('2027-12-24');
});

test('clamps month-end overflow and 29 February to the last valid day', () => {
  expect(nextDueDate('2026-01-31', 'monthly')).toBe('2026-02-28');
  expect(nextDueDate('2024-01-31', 'monthly')).toBe('2024-02-29');
  expect(nextDueDate('2024-02-29', 'yearly')).toBe('2025-02-28');
  expect(nextDueDate('2024-02-29', 'yearly')).not.toBe('2025-03-01');
});

test('generates unpaid occurrence dates from the next due date through a horizon', () => {
  expect(
    occurrenceDatesUntil({
      nextDueOn: '2026-12-24',
      cadence: 'monthly',
      untilOn: '2027-03-24',
    }),
  ).toEqual(['2026-12-24', '2027-01-24', '2027-02-24', '2027-03-24']);
});

test('keeps the original due day after a clamped month-end occurrence', () => {
  expect(
    occurrenceDatesUntil({
      nextDueOn: '2026-01-31',
      cadence: 'monthly',
      untilOn: '2026-04-30',
    }),
  ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('rejects an invalid planning date', () => {
  expect(() => parsePlanningDate('24/12/2026')).toThrow(/date/i);
  expect(() => nextDueDate('2026-02-30', 'monthly')).toThrow(/date/i);
});
