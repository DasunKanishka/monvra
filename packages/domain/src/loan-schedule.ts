import { nextDueDate, parsePlanningDate } from './recurrence.js';
import type { LinkedTransaction } from './bill-occurrence.js';

export type LoanScheduleInput = {
  remainingPrincipalMinor: number;
  rateNumerator: number;
  rateDenominator: number;
  paymentMinor: number;
  nextDueOn: string;
};

export type LoanScheduleRow = {
  dueOn: string;
  paymentMinor: number;
  principalMinor: number;
  interestMinor: number;
  remainingPrincipalMinor: number;
};

export type LoanPaymentResult = {
  remainingPrincipalMinor: number;
  journal: null;
  balanceDeltaMinor: 0;
};

const MAX_PAYMENTS = 600;

function assertIntegerMinor(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

function divideHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator === 0n) {
    throw new Error('Loan rate ratio must use integers');
  }
  const negative = numerator < 0n !== denominator < 0n;
  const absNumerator = numerator < 0n ? -numerator : numerator;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = absNumerator / absDenominator;
  const remainder = absNumerator % absDenominator;
  const rounded = remainder * 2n >= absDenominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function monthlyInterestMinor(
  remainingPrincipalMinor: number,
  rateNumerator: number,
  rateDenominator: number,
): number {
  return Number(
    divideHalfAwayFromZero(
      BigInt(remainingPrincipalMinor) * BigInt(rateNumerator),
      BigInt(rateDenominator) * 12n,
    ),
  );
}

export function generateLoanSchedule(
  input: LoanScheduleInput,
): LoanScheduleRow[] {
  assertIntegerMinor(input.remainingPrincipalMinor);
  assertIntegerMinor(input.rateNumerator);
  assertIntegerMinor(input.rateDenominator);
  assertIntegerMinor(input.paymentMinor);
  if (input.rateDenominator <= 0 || input.rateNumerator < 0) {
    throw new Error('Loan rate ratio must use integers');
  }
  if (input.remainingPrincipalMinor < 0 || input.paymentMinor <= 0) {
    throw new Error('Loan amounts must use integer minor units');
  }

  const rows: LoanScheduleRow[] = [];
  let remaining = input.remainingPrincipalMinor;
  let dueOn = parsePlanningDate(input.nextDueOn);

  while (remaining > 0) {
    if (rows.length >= MAX_PAYMENTS) {
      throw new Error('Loan schedule exceeds the maximum payment count');
    }
    const interestMinor = monthlyInterestMinor(
      remaining,
      input.rateNumerator,
      input.rateDenominator,
    );
    if (input.paymentMinor <= interestMinor && remaining > 0) {
      throw new Error('Loan payment must cover interest');
    }
    const payoffMinor = remaining + interestMinor;
    const paymentMinor = Math.min(input.paymentMinor, payoffMinor);
    const principalMinor = paymentMinor - interestMinor;
    remaining -= principalMinor;
    rows.push({
      dueOn,
      paymentMinor,
      principalMinor,
      interestMinor,
      remainingPrincipalMinor: remaining,
    });
    dueOn = nextDueDate(dueOn, 'monthly');
  }

  return rows;
}

export function applyLoanPayment(input: {
  remainingPrincipalMinor: number;
  principalPortionMinor: number;
  linkedTransaction: LinkedTransaction;
}): LoanPaymentResult {
  assertIntegerMinor(input.remainingPrincipalMinor);
  assertIntegerMinor(input.principalPortionMinor);
  if (input.linkedTransaction.status !== 'posted') {
    throw new Error('Loan payment can link only to a posted transaction');
  }
  if (input.principalPortionMinor < 0) {
    throw new Error('Loan amounts must use integer minor units');
  }
  return {
    remainingPrincipalMinor: Math.max(
      0,
      input.remainingPrincipalMinor - input.principalPortionMinor,
    ),
    journal: null,
    balanceDeltaMinor: 0,
  };
}
