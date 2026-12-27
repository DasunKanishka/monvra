import { expect, test } from 'vitest';
import {
  buildReclassificationJournal,
  canReclassifyCategory,
} from './reclassification.js';

test('moves an expense from the old category account to the new one', () => {
  const journal = buildReclassificationJournal({
    date: '2026-12-25',
    memo: 'Reclassify',
    kind: 'expense',
    fromCategoryAccountId: 'food',
    toCategoryAccountId: 'groceries',
    amountMinor: 2500,
    currency: 'LKR',
  });
  expect(journal.lines).toEqual([
    {
      accountId: 'groceries',
      direction: 'debit',
      amount: { amountMinor: 2500, currency: 'LKR' },
    },
    {
      accountId: 'food',
      direction: 'credit',
      amount: { amountMinor: 2500, currency: 'LKR' },
    },
  ]);
});

test('refuses reversed, transfer, and card-payment rows', () => {
  expect(
    canReclassifyCategory({
      kind: 'expense',
      reversed: true,
    }),
  ).toBe(false);
  expect(
    canReclassifyCategory({
      kind: 'transfer',
      reversed: false,
    }),
  ).toBe(false);
  expect(
    canReclassifyCategory({
      kind: 'card_payment',
      reversed: false,
    }),
  ).toBe(false);
  expect(
    canReclassifyCategory({
      kind: 'expense',
      reversed: false,
    }),
  ).toBe(true);
});
