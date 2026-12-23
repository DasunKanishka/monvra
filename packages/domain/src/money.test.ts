import { expect, test } from 'vitest';
import { createMoney } from './money.js';

test('stores money as integer minor units', () => {
  expect(createMoney(1250, 'LKR')).toEqual({
    amountMinor: 1250,
    currency: 'LKR',
  });
});

test('rejects floating-point money', () => {
  expect(() => createMoney(12.5, 'LKR')).toThrow(
    'Money must use integer minor units',
  );
});
