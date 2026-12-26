import { expect, test } from 'vitest';
import {
  assertNonOverlappingPeriods,
  assertPeriodBounds,
  periodsOverlap,
} from './budget-period.js';

test('accepts inclusive period bounds and rejects an inverted range', () => {
  expect(() => assertPeriodBounds('2026-12-01', '2026-12-31')).not.toThrow();
  expect(() => assertPeriodBounds('2026-12-01', '2026-12-01')).not.toThrow();
  expect(() => assertPeriodBounds('2026-12-31', '2026-12-01')).toThrow(
    /period/i,
  );
  expect(() => assertPeriodBounds('23/12/2026', '2026-12-31')).toThrow(/date/i);
});

test('detects overlapping inclusive periods and allows adjacent periods', () => {
  expect(
    periodsOverlap(
      { startOn: '2026-12-01', endOn: '2026-12-31' },
      { startOn: '2026-12-15', endOn: '2027-01-15' },
    ),
  ).toBe(true);
  expect(
    periodsOverlap(
      { startOn: '2026-12-01', endOn: '2026-12-31' },
      { startOn: '2027-01-01', endOn: '2027-01-31' },
    ),
  ).toBe(false);
});

test('rejects a new period that overlaps an existing owner period', () => {
  expect(() =>
    assertNonOverlappingPeriods(
      [{ startOn: '2026-12-01', endOn: '2026-12-31' }],
      { startOn: '2026-12-20', endOn: '2027-01-10' },
    ),
  ).toThrow(/overlap/i);
  expect(() =>
    assertNonOverlappingPeriods(
      [{ startOn: '2026-12-01', endOn: '2026-12-31' }],
      { startOn: '2027-01-01', endOn: '2027-01-31' },
    ),
  ).not.toThrow();
});
