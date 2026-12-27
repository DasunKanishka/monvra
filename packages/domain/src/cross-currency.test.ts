import { expect, test } from 'vitest';
import { buildCrossCurrencyTransferJournal } from './cross-currency.js';
import { assertBalancedJournal } from './journal.js';
import { createMoney } from './money.js';
import { createRateRatio } from './rate.js';

const rate = createRateRatio('USD', 'LKR', 1221, 4);

test('stores the integer rate snapshot on a cross-currency transfer', () => {
  const result = buildCrossCurrencyTransferJournal({
    date: '2026-12-23',
    memo: 'Move USD to LKR cash',
    fromAccountId: 'usd-cash',
    toAccountId: 'lkr-cash',
    fromAmount: createMoney(1000, 'USD'),
    toAmount: createMoney(305250, 'LKR'),
    balancingCurrency: 'LKR',
    clearingAccountId: 'fx-clearing',
    exchangeDifferenceIncomeAccountId: 'fx-income',
    exchangeDifferenceExpenseAccountId: 'fx-expense',
    rate,
    source: 'manual',
    effectiveOn: '2026-12-20',
  });

  expect(result.snapshot).toEqual({
    original: { amountMinor: 1000, currency: 'USD' },
    converted: { amountMinor: 305250, currency: 'LKR' },
    rate: {
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      numerator: 1221,
      denominator: 4,
    },
    source: 'manual',
    effectiveOn: '2026-12-20',
  });
  expect(Number.isInteger(result.snapshot.rate.numerator)).toBe(true);
  expect(Number.isInteger(result.snapshot.rate.denominator)).toBe(true);
});

test('keeps original amounts and currencies on the posting result', () => {
  const fromAmount = createMoney(1000, 'USD');
  const toAmount = createMoney(305000, 'LKR');
  const result = buildCrossCurrencyTransferJournal({
    date: '2026-12-23',
    memo: 'Move USD to LKR cash',
    fromAccountId: 'usd-cash',
    toAccountId: 'lkr-cash',
    fromAmount,
    toAmount,
    balancingCurrency: 'LKR',
    clearingAccountId: 'fx-clearing',
    exchangeDifferenceIncomeAccountId: 'fx-income',
    exchangeDifferenceExpenseAccountId: 'fx-expense',
    rate,
    source: 'user_override',
    effectiveOn: '2026-12-23',
  });

  expect(result.original).toEqual({ from: fromAmount, to: toAmount });
  expect(
    result.journal.lines.find((line) => line.accountId === 'usd-cash')?.amount,
  ).toEqual(fromAmount);
  expect(
    result.journal.lines.find((line) => line.accountId === 'lkr-cash')?.amount,
  ).toEqual(toAmount);
});

test('balances an exact-rate transfer through FX clearing', () => {
  const result = buildCrossCurrencyTransferJournal({
    date: '2026-12-23',
    memo: 'Move USD to LKR cash',
    fromAccountId: 'usd-cash',
    toAccountId: 'lkr-cash',
    fromAmount: createMoney(1000, 'USD'),
    toAmount: createMoney(305250, 'LKR'),
    balancingCurrency: 'LKR',
    clearingAccountId: 'fx-clearing',
    exchangeDifferenceIncomeAccountId: 'fx-income',
    exchangeDifferenceExpenseAccountId: 'fx-expense',
    rate,
    source: 'manual',
    effectiveOn: '2026-12-20',
  });

  expect(() => assertBalancedJournal(result.journal)).not.toThrow();
  expect(
    result.journal.lines.some((line) => line.accountId === 'fx-clearing'),
  ).toBe(true);
  expect(
    result.journal.lines.some(
      (line) =>
        line.accountId === 'fx-income' || line.accountId === 'fx-expense',
    ),
  ).toBe(false);
  expect(
    result.journal.lines.some(
      (line) => line.accountId === 'food' || line.accountId === 'sales',
    ),
  ).toBe(false);
});

test('posts an exchange difference when valued sides do not match', () => {
  const result = buildCrossCurrencyTransferJournal({
    date: '2026-12-23',
    memo: 'Move USD to LKR cash',
    fromAccountId: 'usd-cash',
    toAccountId: 'lkr-cash',
    fromAmount: createMoney(1000, 'USD'),
    toAmount: createMoney(305000, 'LKR'),
    balancingCurrency: 'LKR',
    clearingAccountId: 'fx-clearing',
    exchangeDifferenceIncomeAccountId: 'fx-income',
    exchangeDifferenceExpenseAccountId: 'fx-expense',
    rate,
    source: 'manual',
    effectiveOn: '2026-12-20',
  });

  expect(() => assertBalancedJournal(result.journal)).not.toThrow();
  expect(
    result.journal.lines.find((line) => line.accountId === 'fx-expense'),
  ).toEqual({
    accountId: 'fx-expense',
    direction: 'debit',
    amount: { amountMinor: 250, currency: 'LKR' },
  });
});

test('fails closed when a cross-currency post has no usable rate', () => {
  expect(() =>
    buildCrossCurrencyTransferJournal({
      date: '2026-12-23',
      memo: 'Move USD to LKR cash',
      fromAccountId: 'usd-cash',
      toAccountId: 'lkr-cash',
      fromAmount: createMoney(1000, 'USD'),
      toAmount: createMoney(305250, 'LKR'),
      balancingCurrency: 'LKR',
      clearingAccountId: 'fx-clearing',
      exchangeDifferenceIncomeAccountId: 'fx-income',
      exchangeDifferenceExpenseAccountId: 'fx-expense',
      rate: null,
      source: 'manual',
      effectiveOn: '2026-12-20',
    }),
  ).toThrow('No usable exchange rate');
});

test('does not invent a 1:1 rate for a missing cross-currency rate', () => {
  expect(() =>
    buildCrossCurrencyTransferJournal({
      date: '2026-12-23',
      memo: 'Move USD to LKR cash',
      fromAccountId: 'usd-cash',
      toAccountId: 'lkr-cash',
      fromAmount: createMoney(1000, 'USD'),
      toAmount: createMoney(1000, 'LKR'),
      balancingCurrency: 'LKR',
      clearingAccountId: 'fx-clearing',
      exchangeDifferenceIncomeAccountId: 'fx-income',
      exchangeDifferenceExpenseAccountId: 'fx-expense',
      rate: null,
      source: 'manual',
      effectiveOn: '2026-12-20',
    }),
  ).toThrow('No usable exchange rate');
});
