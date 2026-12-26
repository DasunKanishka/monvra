import { expect, test } from 'vitest';
import { convertReportAmount } from './report-fx.js';

test('a same-currency amount needs no conversion', () => {
  expect(
    convertReportAmount({
      amountMinor: 2500,
      currency: 'LKR',
      reportCurrency: 'LKR',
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
    convertReportAmount({
      amountMinor: 100,
      currency: 'USD',
      reportCurrency: 'LKR',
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
    convertReportAmount({
      amountMinor: 100,
      currency: 'USD',
      reportCurrency: 'LKR',
      snapshot: null,
    }),
  ).toEqual({
    status: 'unconverted',
    amountMinor: 100,
    currency: 'USD',
  });
});
