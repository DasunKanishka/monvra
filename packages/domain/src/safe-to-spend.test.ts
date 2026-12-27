import { expect, test } from 'vitest';
import { safeToSpend } from './safe-to-spend.js';

test('safe-to-spend lists every term without double-counting spent', () => {
  const result = safeToSpend({
    postedIncomeMinor: 10000,
    allocatedMinor: 8000,
    rolloverMinor: 500,
    spentMinor: 3000,
    envelopeAvailableMinor: [5500],
  });

  expect(result.postedIncomeMinor).toBe(10000);
  expect(result.allocatedMinor).toBe(8000);
  expect(result.unallocatedMinor).toBe(2000);
  expect(result.reservedMinor).toBe(5500);
  expect(result.spentMinor).toBe(3000);
  expect(result.safeToSpendMinor).toBe(7500);
  expect(result.planningCommitmentsMinor).toBe(0);
  expect(result.planningPending).toBe(true);
});

test('safe-to-spend does not subtract bills, loans, or savings goals', () => {
  const result = safeToSpend({
    postedIncomeMinor: 5000,
    allocatedMinor: 5000,
    rolloverMinor: 0,
    spentMinor: 1000,
    envelopeAvailableMinor: [4000],
  });
  expect(result.safeToSpendMinor).toBe(4000);
  expect(result.planningCommitmentsMinor).toBe(0);
});
