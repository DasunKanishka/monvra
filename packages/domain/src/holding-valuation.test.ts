import { expect, test } from 'vitest';
import { allocateHoldings, valueHolding } from './holding-valuation.js';

test('market value and unrealised gain use remaining quantity and stored price', () => {
  const valued = valueHolding({
    securityId: 'sec-1',
    remainingQuantityScale: 2_000_000,
    remainingCostMinor: 20_000,
    currency: 'LKR',
    price: { numerator: 12_000, denominator: 1, currency: 'LKR' },
  });
  expect(valued).toEqual({
    status: 'valued',
    marketValueMinor: 24_000,
    unrealisedGainMinor: 4_000,
    currency: 'LKR',
  });
});

test('a holding with no price on or before the date is unvalued', () => {
  expect(
    valueHolding({
      securityId: 'sec-1',
      remainingQuantityScale: 1_000_000,
      remainingCostMinor: 10_000,
      currency: 'LKR',
      price: null,
    }),
  ).toEqual({
    status: 'unvalued',
    remainingCostMinor: 10_000,
    currency: 'LKR',
  });
});

test('allocation omits unvalued holdings from the valued total', () => {
  const allocation = allocateHoldings([
    {
      securityId: 'sec-1',
      status: 'valued',
      marketValueMinor: 24_000,
      currency: 'LKR',
    },
    {
      securityId: 'sec-2',
      status: 'unvalued',
      remainingCostMinor: 5_000,
      currency: 'LKR',
    },
  ]);
  expect(allocation.valuedTotalMinor).toBe(24_000);
  expect(allocation.rows).toEqual([
    {
      securityId: 'sec-1',
      status: 'valued',
      marketValueMinor: 24_000,
      allocationBps: 10_000,
    },
    { securityId: 'sec-2', status: 'unvalued' },
  ]);
});
