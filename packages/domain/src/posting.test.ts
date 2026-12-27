import { expect, test } from 'vitest';
import { assertBalancedJournal } from './journal.js';
import {
  assertSplitTotal,
  buildCardPaymentJournal,
  buildIncomeExpenseJournal,
  buildOpeningBalanceJournal,
  buildRefundJournal,
  buildTransferJournal,
  reverseJournal,
} from './posting.js';

test('posts an expense as a debit to expense and a credit to the asset account', () => {
  const journal = buildIncomeExpenseJournal({
    date: '2026-12-23',
    memo: 'Groceries',
    kind: 'expense',
    accountId: 'cash',
    categoryAccountId: 'food',
    amountMinor: 250000,
    currency: 'LKR',
  });

  expect(() => assertBalancedJournal(journal)).not.toThrow();
  expect(journal.lines).toEqual([
    {
      accountId: 'food',
      direction: 'debit',
      amount: { amountMinor: 250000, currency: 'LKR' },
    },
    {
      accountId: 'cash',
      direction: 'credit',
      amount: { amountMinor: 250000, currency: 'LKR' },
    },
  ]);
});

test('posts a refund as a debit to the asset and a credit to the expense account', () => {
  const journal = buildRefundJournal({
    date: '2026-12-23',
    memo: 'Returned groceries',
    accountId: 'cash',
    categoryAccountId: 'food',
    amountMinor: 250000,
    currency: 'LKR',
  });

  expect(() => assertBalancedJournal(journal)).not.toThrow();
  expect(journal.lines).toEqual([
    {
      accountId: 'cash',
      direction: 'debit',
      amount: { amountMinor: 250000, currency: 'LKR' },
    },
    {
      accountId: 'food',
      direction: 'credit',
      amount: { amountMinor: 250000, currency: 'LKR' },
    },
  ]);
});

test('transfers value between asset accounts without income or expense lines', () => {
  const journal = buildTransferJournal({
    date: '2026-12-23',
    memo: 'Move to savings',
    fromAccountId: 'cash',
    toAccountId: 'savings',
    amountMinor: 100000,
    currency: 'LKR',
  });

  expect(() => assertBalancedJournal(journal)).not.toThrow();
  expect(journal.lines.map((line) => line.accountId)).toEqual([
    'savings',
    'cash',
  ]);
  expect(journal.lines.every((line) => line.accountId !== 'food')).toBe(true);
});

test('records a credit-card payment as a transfer to the card liability', () => {
  const journal = buildCardPaymentJournal({
    date: '2026-12-23',
    memo: 'Card payment',
    fromAccountId: 'bank',
    cardAccountId: 'visa',
    amountMinor: 80000,
    currency: 'LKR',
  });

  expect(() => assertBalancedJournal(journal)).not.toThrow();
  expect(journal.lines).toEqual([
    {
      accountId: 'visa',
      direction: 'debit',
      amount: { amountMinor: 80000, currency: 'LKR' },
    },
    {
      accountId: 'bank',
      direction: 'credit',
      amount: { amountMinor: 80000, currency: 'LKR' },
    },
  ]);
});

test('rejects split lines that do not sum to the original amount', () => {
  expect(() =>
    assertSplitTotal(250000, [
      { amountMinor: 100000, currency: 'LKR' },
      { amountMinor: 140000, currency: 'LKR' },
    ]),
  ).toThrow('Split lines must sum to the original amount');
});

test('posts an opening balance against opening-balance equity', () => {
  const journal = buildOpeningBalanceJournal({
    date: '2026-12-23',
    memo: 'Opening cash',
    accountId: 'cash',
    equityAccountId: 'opening-equity',
    amountMinor: 500000,
    currency: 'LKR',
    accountKind: 'asset',
  });

  expect(() => assertBalancedJournal(journal)).not.toThrow();
  expect(journal.lines).toEqual([
    {
      accountId: 'cash',
      direction: 'debit',
      amount: { amountMinor: 500000, currency: 'LKR' },
    },
    {
      accountId: 'opening-equity',
      direction: 'credit',
      amount: { amountMinor: 500000, currency: 'LKR' },
    },
  ]);
});

test('reverses a posted journal by swapping debit and credit', () => {
  const original = buildIncomeExpenseJournal({
    date: '2026-12-23',
    memo: 'Groceries',
    kind: 'expense',
    accountId: 'cash',
    categoryAccountId: 'food',
    amountMinor: 250000,
    currency: 'LKR',
  });
  const reversed = reverseJournal(original, '2026-12-24', 'Undo groceries');

  expect(() => assertBalancedJournal(reversed)).not.toThrow();
  expect(reversed.lines).toEqual([
    {
      accountId: 'food',
      direction: 'credit',
      amount: { amountMinor: 250000, currency: 'LKR' },
    },
    {
      accountId: 'cash',
      direction: 'debit',
      amount: { amountMinor: 250000, currency: 'LKR' },
    },
  ]);
});
