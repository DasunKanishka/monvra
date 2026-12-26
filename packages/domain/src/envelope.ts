import { getCurrency } from './currency.js';

const ALLOCATION_PATTERN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;

export type EnvelopeBalanceInput = {
  allocatedMinor: number;
  rolloverMinor: number;
  spentMinor: number;
};

function assertIntegerMinor(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

export function envelopeAvailable(input: EnvelopeBalanceInput): number {
  assertIntegerMinor(input.allocatedMinor);
  assertIntegerMinor(input.rolloverMinor);
  assertIntegerMinor(input.spentMinor);
  return input.allocatedMinor + input.rolloverMinor - input.spentMinor;
}

export function parseAllocationMajorToMinor(
  value: string,
  currency: string,
): number {
  const trimmed = value.trim();
  const match = ALLOCATION_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error('Amount must use integer minor units');
  }

  const minorUnit = getCurrency(currency).minorUnit;
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > minorUnit) {
    throw new Error('Amount must use integer minor units');
  }

  const padded = fraction.padEnd(minorUnit, '0');
  const minor = Number(`${whole}${padded}`);
  if (!Number.isSafeInteger(minor)) {
    throw new Error('Amount must use integer minor units');
  }
  return minor;
}
