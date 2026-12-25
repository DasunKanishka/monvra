import { expect, test } from 'vitest';
import {
  incomeExpenseTotals,
  matchesReportFilter,
  spendByCategory,
  type ReportFilter,
  type ReportLine,
} from './report-filter.js';

const range: ReportFilter = {
  fromOn: '2026-12-01',
  toOn: '2026-12-31',
};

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

test('a row outside the inclusive date, account, category, or tag filter is omitted', () => {
  expect(
    matchesReportFilter(line({ kind: 'expense', amountMinor: 2500 }), range),
  ).toBe(true);
  expect(
    matchesReportFilter(
      line({ kind: 'expense', amountMinor: 2500, postedOn: '2026-11-30' }),
      range,
    ),
  ).toBe(false);
  expect(
    matchesReportFilter(line({ kind: 'expense', amountMinor: 2500 }), {
      ...range,
      accountId: 'bank',
    }),
  ).toBe(false);
  expect(
    matchesReportFilter(line({ kind: 'expense', amountMinor: 2500 }), {
      ...range,
      categoryId: 'transport',
    }),
  ).toBe(false);
  expect(
    matchesReportFilter(line({ kind: 'expense', amountMinor: 2500 }), {
      ...range,
      tagId: 'holiday',
    }),
  ).toBe(false);
  expect(
    matchesReportFilter(
      line({ kind: 'expense', amountMinor: 2500, tagIds: ['holiday'] }),
      { ...range, tagId: 'holiday' },
    ),
  ).toBe(true);
});

test('split lines count in their own categories', () => {
  const rows = spendByCategory(
    [
      line({
        kind: 'expense',
        amountMinor: 3000,
        categoryId: null,
        splits: [
          { categoryId: 'food', amountMinor: 1000 },
          { categoryId: 'transport', amountMinor: 2000 },
        ],
      }),
    ],
    range,
  );
  expect(rows.categories).toEqual([
    { categoryId: 'food', spentMinor: 1000 },
    { categoryId: 'transport', spentMinor: 2000 },
  ]);
  expect(rows.uncategorisedMinor).toBe(0);
});

test('income, expense, and net omit excluded kinds and refunds reduce expense', () => {
  expect(
    incomeExpenseTotals(
      [
        line({ kind: 'income', amountMinor: 10000, categoryId: 'salary' }),
        line({ kind: 'expense', amountMinor: 2500 }),
        line({ kind: 'refund', amountMinor: 500 }),
        line({ kind: 'transfer', amountMinor: 4000, categoryId: null }),
        line({
          kind: 'card_payment',
          amountMinor: 3000,
          categoryId: null,
        }),
        line({ kind: 'expense', amountMinor: 900, reversed: true }),
        line({
          kind: 'expense',
          amountMinor: 700,
          excludedFromReport: true,
        }),
      ],
      range,
    ),
  ).toEqual({
    incomeMinor: 10000,
    expenseMinor: 2000,
    netMinor: 8000,
  });
});

test('uncategorised spend is listed separately and is not assigned a named category', () => {
  const rows = spendByCategory(
    [
      line({ kind: 'expense', amountMinor: 1500, categoryId: null }),
      line({ kind: 'refund', amountMinor: 200, categoryId: null }),
      line({ kind: 'expense', amountMinor: 800, categoryId: 'food' }),
    ],
    range,
  );
  expect(rows.categories).toEqual([{ categoryId: 'food', spentMinor: 800 }]);
  expect(rows.uncategorisedMinor).toBe(1300);
});
