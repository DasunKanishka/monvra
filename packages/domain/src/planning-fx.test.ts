import { expect, test } from 'vitest';
import { convertPlanningAmount } from './planning-fx.js';

test('leaves a same-currency planning amount unchanged', () => {
  expect(
    convertPlanningAmount({
      amountMinor: 2500,
      currency: 'LKR',
      planningCurrency: 'LKR',
      snapshot: null,
    }),
  ).toEqual({
    status: 'converted',
    amountMinor: 2500,
    currency: 'LKR',
  });
});

test('converts a foreign-currency amount with the stored snapshot', () => {
  expect(
    convertPlanningAmount({
      amountMinor: 1000,
      currency: 'USD',
      planningCurrency: 'LKR',
      snapshot: {
        baseCurrency: 'USD',
        quoteCurrency: 'LKR',
        numerator: 300,
        denominator: 1,
      },
    }),
  ).toEqual({
    status: 'converted',
    amountMinor: 300000,
    currency: 'LKR',
  });
});

test('leaves a missing snapshot unconverted and does not invent a rate', () => {
  expect(
    convertPlanningAmount({
      amountMinor: 1000,
      currency: 'USD',
      planningCurrency: 'LKR',
      snapshot: null,
    }),
  ).toEqual({
    status: 'unconverted',
    amountMinor: 1000,
    currency: 'USD',
  });
});
