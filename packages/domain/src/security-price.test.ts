import { expect, test } from 'vitest';
import {
  parseUnitPriceDecimal,
  selectSecurityPrice,
  type DatedSecurityPrice,
} from './security-price.js';

test('parses a decimal unit-price string into a positive integer ratio', () => {
  expect(parseUnitPriceDecimal('10.50', 'LKR')).toEqual({
    numerator: 1050,
    denominator: 1,
    currency: 'LKR',
  });
  expect(parseUnitPriceDecimal('10.125', 'LKR')).toEqual({
    numerator: 2025,
    denominator: 2,
    currency: 'LKR',
  });
});

test('rejects zero, negative, and non-decimal unit prices', () => {
  expect(() => parseUnitPriceDecimal('0', 'LKR')).toThrow(
    'Price must be a positive decimal',
  );
  expect(() => parseUnitPriceDecimal('-1.2', 'LKR')).toThrow(
    'Price must be a positive decimal',
  );
  expect(() => parseUnitPriceDecimal('abc', 'LKR')).toThrow(
    'Price must be a positive decimal',
  );
});

test('selects the latest stored price on or before the requested date', () => {
  const prices: DatedSecurityPrice[] = [
    {
      securityId: 'sec-1',
      effectiveOn: '2026-12-01',
      numerator: 1000,
      denominator: 1,
      currency: 'LKR',
      source: 'manual',
      recordedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      securityId: 'sec-1',
      effectiveOn: '2026-12-10',
      numerator: 1100,
      denominator: 1,
      currency: 'LKR',
      source: 'manual',
      recordedAt: '2026-12-10T00:00:00.000Z',
    },
    {
      securityId: 'sec-1',
      effectiveOn: '2026-12-20',
      numerator: 1200,
      denominator: 1,
      currency: 'LKR',
      source: 'csv_import',
      recordedAt: '2026-12-20T00:00:00.000Z',
    },
  ];

  expect(selectSecurityPrice(prices, 'sec-1', '2026-12-15')?.numerator).toBe(
    1100,
  );
  expect(selectSecurityPrice(prices, 'sec-1', '2026-11-30')).toBeNull();
});
