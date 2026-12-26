import { expect, test } from 'vitest';
import { convertHoldingValue } from './investments-fx.js';

test('a same-currency holding value needs no conversion', () => {
  expect(
    convertHoldingValue({
      amountMinor: 24_000,
      currency: 'LKR',
      investmentsCurrency: 'LKR',
      rate: null,
    }),
  ).toEqual({
    status: 'converted',
    amountMinor: 24_000,
    currency: 'LKR',
  });
});

test('a foreign holding value converts only with a stored rate', () => {
  expect(
    convertHoldingValue({
      amountMinor: 100,
      currency: 'USD',
      investmentsCurrency: 'LKR',
      rate: {
        baseCurrency: 'USD',
        quoteCurrency: 'LKR',
        numerator: 300,
        denominator: 1,
      },
    }),
  ).toEqual({
    status: 'converted',
    amountMinor: 30_000,
    currency: 'LKR',
  });
});

test('a missing rate leaves a foreign holding value unconverted', () => {
  expect(
    convertHoldingValue({
      amountMinor: 100,
      currency: 'USD',
      investmentsCurrency: 'LKR',
      rate: null,
    }),
  ).toEqual({
    status: 'unconverted',
    amountMinor: 100,
    currency: 'USD',
  });
});
