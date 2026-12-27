import { expect, test } from 'vitest';
import { convertMoney, createConversionSnapshot } from './convert.js';
import { createMoney } from './money.js';
import { createRateRatio } from './rate.js';

test('converts USD to LKR with integer arithmetic and keeps the original amount', () => {
  const original = createMoney(1000, 'USD');
  const converted = convertMoney(
    original,
    'LKR',
    createRateRatio('USD', 'LKR', 1221, 4),
  );

  expect(original).toEqual({ amountMinor: 1000, currency: 'USD' });
  expect(converted).toEqual({ amountMinor: 305250, currency: 'LKR' });
});

test('converts through 0-decimal and 3-decimal currencies', () => {
  expect(
    convertMoney(
      createMoney(1000, 'JPY'),
      'USD',
      createRateRatio('USD', 'JPY', 150, 1),
    ),
  ).toEqual({ amountMinor: 667, currency: 'USD' });

  expect(
    convertMoney(
      createMoney(1000, 'KWD'),
      'LKR',
      createRateRatio('KWD', 'LKR', 1000, 1),
    ),
  ).toEqual({ amountMinor: 100000, currency: 'LKR' });
});

test('does not compute conversion through IEEE-754 division of the stored rate', () => {
  expect(
    convertMoney(
      createMoney(195, 'USD'),
      'LKR',
      createRateRatio('USD', 'LKR', 1, 6),
    ),
  ).toEqual({ amountMinor: 33, currency: 'LKR' });
});

test('rounds half away from zero to the target minor unit', () => {
  expect(
    convertMoney(
      createMoney(1, 'LKR'),
      'USD',
      createRateRatio('LKR', 'USD', 1, 2),
    ),
  ).toEqual({ amountMinor: 1, currency: 'USD' });
});

test('same-currency conversion is identity and needs no stored rate', () => {
  const original = createMoney(2500, 'LKR');
  expect(convertMoney(original, 'LKR', null)).toEqual(original);
});

test('fails closed when a cross-currency conversion has no rate', () => {
  expect(() => convertMoney(createMoney(1000, 'USD'), 'LKR', null)).toThrow(
    'No usable exchange rate',
  );
});

test('builds an immutable snapshot with source and effective date', () => {
  const snapshot = createConversionSnapshot({
    original: createMoney(1000, 'USD'),
    targetCurrency: 'LKR',
    rate: createRateRatio('USD', 'LKR', 1221, 4),
    source: 'manual',
    effectiveOn: '2026-12-20',
  });

  expect(snapshot).toEqual({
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
});
