import { expect, test } from 'vitest';
import { QUANTITY_SCALE, parseQuantityDecimal } from './quantity.js';

test('parses a decimal quantity string into integer millionths', () => {
  expect(QUANTITY_SCALE).toBe(1_000_000);
  expect(parseQuantityDecimal('1')).toBe(1_000_000);
  expect(parseQuantityDecimal('1.5')).toBe(1_500_000);
  expect(parseQuantityDecimal('0.000001')).toBe(1);
});

test('rejects zero, negative, and quantities finer than millionths', () => {
  expect(() => parseQuantityDecimal('0')).toThrow(
    'Quantity must be a positive decimal',
  );
  expect(() => parseQuantityDecimal('-1')).toThrow(
    'Quantity must be a positive decimal',
  );
  expect(() => parseQuantityDecimal('1.0000001')).toThrow(
    'Quantity must be a positive decimal',
  );
  expect(() => parseQuantityDecimal('abc')).toThrow(
    'Quantity must be a positive decimal',
  );
});
