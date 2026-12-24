import { expect, test } from 'vitest';
import { fullSafeToSpend, safeToSpendHorizon } from './full-safe-to-spend.js';

test('lists every term and subtracts uncovered planning commitments', () => {
  const result = fullSafeToSpend({
    unallocatedMinor: 20000,
    reservedMinor: 8000,
    unpaidBillsMinor: 5000,
    loanPaymentsDueMinor: 3000,
    goalContributionsMinor: 2000,
    coveredByEnvelopeMinor: 0,
  });
  expect(result.unallocatedMinor).toBe(20000);
  expect(result.reservedMinor).toBe(8000);
  expect(result.unpaidBillsMinor).toBe(5000);
  expect(result.loanPaymentsDueMinor).toBe(3000);
  expect(result.goalContributionsMinor).toBe(2000);
  expect(result.coveredByEnvelopeMinor).toBe(0);
  expect(result.planningCommitmentsMinor).toBe(10000);
  expect(result.safeToSpendMinor).toBe(18000);
  expect(result.planningPending).toBe(false);
});

test('does not subtract a commitment already covered by a linked envelope reserve', () => {
  const result = fullSafeToSpend({
    unallocatedMinor: 20000,
    reservedMinor: 8000,
    unpaidBillsMinor: 5000,
    loanPaymentsDueMinor: 0,
    goalContributionsMinor: 0,
    coveredByEnvelopeMinor: 5000,
  });
  expect(result.planningCommitmentsMinor).toBe(0);
  expect(result.safeToSpendMinor).toBe(28000);
});

test('defaults the horizon to the open budget period or the current calendar month', () => {
  expect(
    safeToSpendHorizon({
      todayOn: '2026-12-24',
      openPeriod: { startOn: '2026-12-01', endOn: '2026-12-31' },
    }),
  ).toEqual({ startOn: '2026-12-01', endOn: '2026-12-31' });
  expect(
    safeToSpendHorizon({
      todayOn: '2026-12-24',
      openPeriod: null,
    }),
  ).toEqual({ startOn: '2026-12-01', endOn: '2026-12-31' });
});
