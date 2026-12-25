import { expect, test } from 'vitest';
import {
  expenseDeltaMinor,
  includeInIncomeExpenseReport,
  type ReportInclusionInput,
} from './report-inclusion.js';

function input(
  overrides: Partial<ReportInclusionInput> & Pick<ReportInclusionInput, 'kind'>,
): ReportInclusionInput {
  return {
    reversed: false,
    excludedFromReport: false,
    ...overrides,
  };
}

test('income, expense, and refund rows can enter an income and expense report', () => {
  expect(includeInIncomeExpenseReport(input({ kind: 'income' }))).toBe(true);
  expect(includeInIncomeExpenseReport(input({ kind: 'expense' }))).toBe(true);
  expect(includeInIncomeExpenseReport(input({ kind: 'refund' }))).toBe(true);
});

test('transfers, card payments, opening balances, reversed rows, and excluded rows stay out', () => {
  expect(includeInIncomeExpenseReport(input({ kind: 'transfer' }))).toBe(false);
  expect(includeInIncomeExpenseReport(input({ kind: 'card_payment' }))).toBe(
    false,
  );
  expect(includeInIncomeExpenseReport(input({ kind: 'opening_balance' }))).toBe(
    false,
  );
  expect(
    includeInIncomeExpenseReport(input({ kind: 'expense', reversed: true })),
  ).toBe(false);
  expect(
    includeInIncomeExpenseReport(
      input({ kind: 'expense', excludedFromReport: true }),
    ),
  ).toBe(false);
});

test('a refund reduces expense in integer minor units', () => {
  expect(expenseDeltaMinor('expense', 2500)).toBe(2500);
  expect(expenseDeltaMinor('refund', 500)).toBe(-500);
});
