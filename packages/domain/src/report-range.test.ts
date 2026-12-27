import { expect, test } from 'vitest';
import {
  compareReportRanges,
  currentMonthRange,
  dailyExpenseHeatmap,
  previousEqualLengthRange,
} from './report-range.js';
import type { ReportLine } from './report-filter.js';

function line(
  overrides: Partial<ReportLine> & Pick<ReportLine, 'kind' | 'amountMinor'>,
): ReportLine {
  return {
    postedOn: '2026-12-10',
    accountId: 'cash',
    categoryId: 'food',
    tagIds: [],
    splits: [],
    reversed: false,
    excludedFromReport: false,
    ...overrides,
  };
}

test('the default range is the current calendar month in the user timezone', () => {
  expect(currentMonthRange('2026-12-25')).toEqual({
    fromOn: '2026-12-01',
    toOn: '2026-12-31',
  });
  expect(currentMonthRange('2026-02-03')).toEqual({
    fromOn: '2026-02-01',
    toOn: '2026-02-28',
  });
});

test('heatmap dates cover every inclusive day, including zero-spend days', () => {
  const cells = dailyExpenseHeatmap(
    [
      line({ kind: 'expense', amountMinor: 2500, postedOn: '2026-12-02' }),
      line({ kind: 'refund', amountMinor: 500, postedOn: '2026-12-02' }),
      line({
        kind: 'transfer',
        amountMinor: 9000,
        postedOn: '2026-12-03',
        categoryId: null,
      }),
    ],
    { fromOn: '2026-12-01', toOn: '2026-12-03' },
  );
  expect(cells).toEqual([
    { on: '2026-12-01', expenseMinor: 0 },
    { on: '2026-12-02', expenseMinor: 2000 },
    { on: '2026-12-03', expenseMinor: 0 },
  ]);
});

test('the prior range is the immediately preceding equal-length range and comparison uses integers', () => {
  expect(
    previousEqualLengthRange({ fromOn: '2026-12-01', toOn: '2026-12-31' }),
  ).toEqual({ fromOn: '2026-10-31', toOn: '2026-11-30' });
  expect(
    compareReportRanges({ currentMinor: 4000, previousMinor: 2500 }),
  ).toEqual({
    currentMinor: 4000,
    previousMinor: 2500,
    deltaMinor: 1500,
  });
});
