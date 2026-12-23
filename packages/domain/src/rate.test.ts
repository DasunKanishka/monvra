import { expect, test } from 'vitest';
import {
  invertRateRatio,
  parseRateDecimal,
  selectRate,
  type DatedRate,
} from './rate.js';

test('parses a decimal rate string into a reduced positive integer ratio', () => {
  expect(parseRateDecimal('305.25')).toEqual({
    numerator: 1221,
    denominator: 4,
  });
  expect(parseRateDecimal('300')).toEqual({
    numerator: 300,
    denominator: 1,
  });
});

test('rejects zero, negative, and non-decimal rates', () => {
  expect(() => parseRateDecimal('0')).toThrow(
    'Rate must be a positive decimal',
  );
  expect(() => parseRateDecimal('-1.2')).toThrow(
    'Rate must be a positive decimal',
  );
  expect(() => parseRateDecimal('12.3.4')).toThrow(
    'Rate must be a positive decimal',
  );
  expect(() => parseRateDecimal('abc')).toThrow(
    'Rate must be a positive decimal',
  );
});

test('inverts a stored ratio by swapping numerator and denominator', () => {
  expect(
    invertRateRatio({
      baseCurrency: 'USD',
      quoteCurrency: 'LKR',
      numerator: 1221,
      denominator: 4,
    }),
  ).toEqual({
    baseCurrency: 'LKR',
    quoteCurrency: 'USD',
    numerator: 4,
    denominator: 1221,
  });
});

const history: DatedRate[] = [
  {
    id: 'old',
    baseCurrency: 'USD',
    quoteCurrency: 'LKR',
    numerator: 300,
    denominator: 1,
    source: 'manual',
    effectiveOn: '2026-12-01',
    recordedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'later-same-day',
    baseCurrency: 'USD',
    quoteCurrency: 'LKR',
    numerator: 1221,
    denominator: 4,
    source: 'manual',
    effectiveOn: '2026-12-20',
    recordedAt: '2026-12-20T08:00:00.000Z',
  },
  {
    id: 'correction',
    baseCurrency: 'USD',
    quoteCurrency: 'LKR',
    numerator: 310,
    denominator: 1,
    source: 'manual',
    effectiveOn: '2026-12-20',
    recordedAt: '2026-12-20T12:00:00.000Z',
  },
];

test('selects the latest recorded rate on or before the requested date', () => {
  expect(selectRate(history, 'USD', 'LKR', '2026-12-20')?.id).toBe(
    'correction',
  );
  expect(selectRate(history, 'USD', 'LKR', '2026-12-10')?.id).toBe('old');
});

test('uses the inverse of the opposite pair when the direct pair is absent', () => {
  const selected = selectRate(history, 'LKR', 'USD', '2026-12-20');
  expect(selected).toMatchObject({
    baseCurrency: 'LKR',
    quoteCurrency: 'USD',
    numerator: 1,
    denominator: 310,
    source: 'manual',
    effectiveOn: '2026-12-20',
  });
});

test('fails closed when no usable rate exists for the pair and date', () => {
  expect(selectRate(history, 'USD', 'LKR', '2026-11-30')).toBeNull();
  expect(selectRate(history, 'EUR', 'LKR', '2026-12-20')).toBeNull();
});
