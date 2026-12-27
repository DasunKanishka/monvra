import { expect, test } from 'vitest';
import {
  applySplit,
  consumeFifoLots,
  remainingQuantityScale,
  type HoldingLot,
} from './holding-lot.js';

const lots: HoldingLot[] = [
  {
    id: 'lot-1',
    remainingQuantityScale: 1_000_000,
    remainingCostMinor: 10_000,
  },
  {
    id: 'lot-2',
    remainingQuantityScale: 2_000_000,
    remainingCostMinor: 24_000,
  },
];

test('a sell consumes oldest lots first and keeps leftover cost in integer minor units', () => {
  const result = consumeFifoLots(lots, 1_500_000);
  expect(result.consumedCostMinor).toBe(16_000);
  expect(result.lots).toEqual([
    {
      id: 'lot-2',
      remainingQuantityScale: 1_500_000,
      remainingCostMinor: 18_000,
    },
  ]);
  expect(remainingQuantityScale(result.lots)).toBe(1_500_000);
});

test('a sell that exceeds remaining quantity fails closed and changes no lots', () => {
  expect(() => consumeFifoLots(lots, 4_000_000)).toThrow(
    'Sell quantity exceeds remaining holdings',
  );
  expect(remainingQuantityScale(lots)).toBe(3_000_000);
});

test('a split multiplies remaining quantity and preserves total cost basis', () => {
  const split = applySplit(lots, 2, 1);
  expect(split).toEqual([
    {
      id: 'lot-1',
      remainingQuantityScale: 2_000_000,
      remainingCostMinor: 10_000,
    },
    {
      id: 'lot-2',
      remainingQuantityScale: 4_000_000,
      remainingCostMinor: 24_000,
    },
  ]);
});
