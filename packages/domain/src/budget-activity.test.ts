import { expect, test } from 'vitest';
import {
  postedIncomeMinor,
  spentForCategory,
  uncategorisedSpentMinor,
  type BudgetActivityLine,
} from './budget-activity.js';

const period = { startOn: '2026-12-01', endOn: '2026-12-31' };

function line(
  overrides: Partial<BudgetActivityLine> &
    Pick<BudgetActivityLine, 'kind' | 'amountMinor'>,
): BudgetActivityLine {
  return {
    postedOn: '2026-12-10',
    categoryId: 'food',
    splits: [],
    reversed: false,
    excludedFromBudget: false,
    ...overrides,
  };
}

test('a posted expense increases spent and a refund reduces it', () => {
  const lines = [
    line({ kind: 'expense', amountMinor: 2500 }),
    line({ kind: 'refund', amountMinor: 500 }),
  ];
  expect(spentForCategory(lines, 'food', period)).toBe(2000);
});

test('split lines count against their categories', () => {
  const lines = [
    line({
      kind: 'expense',
      amountMinor: 3000,
      categoryId: null,
      splits: [
        { categoryId: 'food', amountMinor: 1000 },
        { categoryId: 'transport', amountMinor: 2000 },
      ],
    }),
  ];
  expect(spentForCategory(lines, 'food', period)).toBe(1000);
  expect(spentForCategory(lines, 'transport', period)).toBe(2000);
});

test('transfers, card payments, reversed rows, and excluded rows do not count as spent', () => {
  const lines = [
    line({ kind: 'transfer', amountMinor: 2500, categoryId: null }),
    line({ kind: 'card_payment', amountMinor: 2500, categoryId: null }),
    line({ kind: 'expense', amountMinor: 2500, reversed: true }),
    line({ kind: 'expense', amountMinor: 2500, excludedFromBudget: true }),
    line({
      kind: 'expense',
      amountMinor: 2500,
      postedOn: '2026-11-30',
    }),
  ];
  expect(spentForCategory(lines, 'food', period)).toBe(0);
});

test('posted income increases funds available and uncategorised expense is reported separately', () => {
  const lines = [
    line({ kind: 'income', amountMinor: 10000, categoryId: 'salary' }),
    line({ kind: 'income', amountMinor: 2000, excludedFromBudget: true }),
    line({ kind: 'transfer', amountMinor: 5000, categoryId: null }),
    line({ kind: 'expense', amountMinor: 1500, categoryId: null }),
  ];
  expect(postedIncomeMinor(lines, period)).toBe(10000);
  expect(uncategorisedSpentMinor(lines, period)).toBe(1500);
});
