import { expect, test } from 'vitest';
import { convertBudgetAmount } from './budget-fx.js';

test('a same-currency amount needs no conversion', () => {
  expect(
    convertBudgetAmount({
      amountMinor: 2500,
      currency: 'LKR',
      budgetCurrency: 'LKR',
      snapshot: null,
    }),
  ).toEqual({
    status: 'converted',
    amountMinor: 2500,
    currency: 'LKR',
  });
});

test('a foreign-currency amount converts with the stored snapshot', () => {
  expect(
    convertBudgetAmount({
      amountMinor: 100,
      currency: 'USD',
      budgetCurrency: 'LKR',
      snapshot: {
        baseCurrency: 'USD',
        quoteCurrency: 'LKR',
        numerator: 300,
        denominator: 1,
      },
    }),
  ).toEqual({
    status: 'converted',
    amountMinor: 30000,
    currency: 'LKR',
  });
});

test('a missing snapshot leaves the amount unconverted and does not invent a rate', () => {
  expect(
    convertBudgetAmount({
      amountMinor: 100,
      currency: 'USD',
      budgetCurrency: 'LKR',
      snapshot: null,
    }),
  ).toEqual({
    status: 'unconverted',
    amountMinor: 100,
    currency: 'USD',
  });
});
