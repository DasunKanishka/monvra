import { expect, test } from 'vitest';
import {
  compareBenchmark,
  moneyWeightedReturn,
  timeWeightedReturn,
} from './portfolio-return.js';

test('TWR uses valuations at each external cash-flow date', () => {
  const result = timeWeightedReturn([
    { on: '2026-01-01', valueMinor: 100_000, cashFlowMinor: 100_000 },
    { on: '2026-07-01', valueMinor: 110_000, cashFlowMinor: 0 },
    { on: '2026-12-31', valueMinor: 121_000, cashFlowMinor: 0 },
  ]);
  expect(result).toEqual({ status: 'available', returnBps: 2100 });
});

test('MWR returns unavailable when a required valuation is missing or the solver does not converge', () => {
  expect(
    moneyWeightedReturn([
      { on: '2026-01-01', valueMinor: null, cashFlowMinor: -100_000 },
      { on: '2026-12-31', valueMinor: 110_000, cashFlowMinor: 110_000 },
    ]),
  ).toEqual({ status: 'unavailable' });
});

test('a user-entered benchmark series can be read as start and end values', () => {
  expect(
    compareBenchmark([
      { on: '2026-01-01', value: 1000 },
      { on: '2026-12-31', value: 1100 },
    ]),
  ).toEqual({
    status: 'available',
    startValue: 1000,
    endValue: 1100,
    changeBps: 1000,
  });
});
