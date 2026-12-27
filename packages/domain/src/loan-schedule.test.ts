import { expect, test } from 'vitest';
import { applyLoanPayment, generateLoanSchedule } from './loan-schedule.js';

test('splits each payment into integer principal and interest portions', () => {
  const schedule = generateLoanSchedule({
    remainingPrincipalMinor: 100000,
    rateNumerator: 12,
    rateDenominator: 100,
    paymentMinor: 30000,
    nextDueOn: '2026-12-24',
  });
  expect(schedule[0]?.dueOn).toBe('2026-12-24');
  expect(schedule[0]?.interestMinor).toBe(1000);
  expect(schedule[0]?.principalMinor).toBe(29000);
  expect(schedule[0]?.paymentMinor).toBe(30000);
  expect(
    schedule.every(
      (row) =>
        Number.isInteger(row.paymentMinor) &&
        Number.isInteger(row.principalMinor) &&
        Number.isInteger(row.interestMinor),
    ),
  ).toBe(true);
});

test('puts leftover remainder on the final payment', () => {
  const schedule = generateLoanSchedule({
    remainingPrincipalMinor: 50000,
    rateNumerator: 0,
    rateDenominator: 1,
    paymentMinor: 30000,
    nextDueOn: '2026-12-24',
  });
  expect(schedule).toHaveLength(2);
  expect(schedule[0]?.principalMinor).toBe(30000);
  expect(schedule[1]?.principalMinor).toBe(20000);
  expect(schedule[1]?.paymentMinor).toBe(20000);
  expect(schedule[1]?.interestMinor).toBe(0);
});

test('linking a posted payment reduces remaining principal by the principal portion and writes no journal', () => {
  const result = applyLoanPayment({
    remainingPrincipalMinor: 100000,
    principalPortionMinor: 29000,
    linkedTransaction: { id: 'txn-1', status: 'posted' },
  });
  expect(result.remainingPrincipalMinor).toBe(71000);
  expect(result.journal).toBeNull();
  expect(result.balanceDeltaMinor).toBe(0);
});

test('rejects a float payment or a payment that does not cover interest', () => {
  expect(() =>
    generateLoanSchedule({
      remainingPrincipalMinor: 100000,
      rateNumerator: 12,
      rateDenominator: 100,
      paymentMinor: 10.5,
      nextDueOn: '2026-12-24',
    }),
  ).toThrow(/integer minor units/i);
  expect(() =>
    generateLoanSchedule({
      remainingPrincipalMinor: 100000,
      rateNumerator: 12,
      rateDenominator: 100,
      paymentMinor: 500,
      nextDueOn: '2026-12-24',
    }),
  ).toThrow(/interest/i);
});
