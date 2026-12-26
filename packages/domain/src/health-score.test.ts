import { expect, test } from 'vitest';
import {
  budgetAdherenceFactor,
  cashFlowStabilityFactor,
  debtToIncomeFactor,
  emergencyFundFactor,
  healthScore,
  savingsRateFactor,
} from './health-score.js';

test('computes savings rate from integer income and expense', () => {
  expect(savingsRateFactor(10000, 2500)).toMatchObject({
    available: true,
    resultBasisPoints: 7500,
  });
  expect(savingsRateFactor(0, 2500).available).toBe(false);
});

test('computes emergency-fund coverage on a labelled six-month scale', () => {
  expect(emergencyFundFactor(60000, 10000, 3)).toMatchObject({
    available: true,
    resultBasisPoints: 10000,
  });
  expect(emergencyFundFactor(60000, 10000, 2).available).toBe(false);
});

test('treats no loans as zero debt-to-income and refuses missing income', () => {
  expect(debtToIncomeFactor(0, 10000)).toMatchObject({
    available: true,
    resultBasisPoints: 10000,
  });
  expect(debtToIncomeFactor(2500, 0).available).toBe(false);
});

test('computes budget adherence from envelopes that are not negative', () => {
  expect(budgetAdherenceFactor([100, -1, 0], true)).toMatchObject({
    available: true,
    resultBasisPoints: 6666,
  });
  expect(budgetAdherenceFactor([100], false).available).toBe(false);
});

test('computes cash-flow stability from three complete months', () => {
  expect(cashFlowStabilityFactor([100, -1, 0])).toMatchObject({
    available: true,
    resultBasisPoints: 6666,
  });
  expect(cashFlowStabilityFactor([100, 0]).available).toBe(false);
});

test('omits unavailable factors and returns unavailable when none can be computed', () => {
  expect(
    healthScore([savingsRateFactor(10000, 0), emergencyFundFactor(0, 0, 0)]),
  ).toMatchObject({
    status: 'available',
    scoreBasisPoints: 10000,
  });
  expect(healthScore([savingsRateFactor(0, 100)])).toEqual({
    status: 'unavailable',
    scoreBasisPoints: null,
    factors: [savingsRateFactor(0, 100)],
  });
});
