import { expect, test } from 'vitest';
import { invoicePaymentMatches, invoiceTotalMinor } from './invoice.js';

test('sums integer invoice lines into a total', () => {
  expect(
    invoiceTotalMinor([{ amountMinor: 10000 }, { amountMinor: 2500 }]),
  ).toBe(12500);
});

test('refuses an empty invoice or a non-integer line amount', () => {
  expect(() => invoiceTotalMinor([])).toThrow(
    'Invoice must have at least one line',
  );
  expect(() => invoiceTotalMinor([{ amountMinor: 10.5 }])).toThrow(
    'Invoice lines must use integer minor units',
  );
  expect(() => invoiceTotalMinor([{ amountMinor: -1 }])).toThrow(
    'Invoice lines must use integer minor units',
  );
});

test('matches payment only for posted income with the same amount and currency', () => {
  expect(
    invoicePaymentMatches({
      invoiceTotalMinor: 12500,
      invoiceCurrency: 'LKR',
      postedAmountMinor: 12500,
      postedCurrency: 'LKR',
      postedKind: 'income',
      reversed: false,
    }),
  ).toBe(true);
});

test('refuses reversed, expense, transfer, or mismatched payment rows', () => {
  const base = {
    invoiceTotalMinor: 12500,
    invoiceCurrency: 'LKR',
    postedAmountMinor: 12500,
    postedCurrency: 'LKR',
    postedKind: 'income' as const,
    reversed: false,
  };
  expect(invoicePaymentMatches({ ...base, reversed: true })).toBe(false);
  expect(invoicePaymentMatches({ ...base, postedKind: 'expense' })).toBe(false);
  expect(invoicePaymentMatches({ ...base, postedKind: 'transfer' })).toBe(
    false,
  );
  expect(invoicePaymentMatches({ ...base, postedAmountMinor: 12000 })).toBe(
    false,
  );
  expect(invoicePaymentMatches({ ...base, postedCurrency: 'USD' })).toBe(false);
});
