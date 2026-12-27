import { expect, test } from 'vitest';
import { goalProgress } from './savings-goal.js';

test('progress equals the sum of linked posted non-reversed contributions', () => {
  const result = goalProgress({
    targetMinor: 100000,
    plannedContributionMinor: 10000,
    contributions: [
      { amountMinor: 4000, status: 'posted' },
      { amountMinor: 2500, status: 'posted' },
    ],
  });
  expect(result.progressMinor).toBe(6500);
  expect(result.remainingMinor).toBe(93500);
});

test('a reversed linked contribution does not count toward progress', () => {
  const result = goalProgress({
    targetMinor: 100000,
    plannedContributionMinor: 10000,
    contributions: [
      { amountMinor: 4000, status: 'posted' },
      { amountMinor: 2500, status: 'reversed' },
    ],
  });
  expect(result.progressMinor).toBe(4000);
});

test('a planned contribution is listed separately and does not change a derived balance', () => {
  const result = goalProgress({
    targetMinor: 100000,
    plannedContributionMinor: 10000,
    contributions: [],
  });
  expect(result.plannedContributionMinor).toBe(10000);
  expect(result.progressMinor).toBe(0);
  expect(result.balanceDeltaMinor).toBe(0);
  expect(result.journal).toBeNull();
});

test('rejects a float contribution amount', () => {
  expect(() =>
    goalProgress({
      targetMinor: 100000,
      plannedContributionMinor: 10000,
      contributions: [{ amountMinor: 10.5, status: 'posted' }],
    }),
  ).toThrow(/integer minor units/i);
});
