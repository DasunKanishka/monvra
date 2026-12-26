import { getCurrency } from './currency.js';
import { parseSignedMajorToMinor, parseStatementDate } from './import-line.js';

const ACTUAL_DATE_PATTERN = /^(\d{4})(\d{2})(\d{2})$/;
const FIREFLY_DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(?:$|T)/;

function currencyMinorUnit(currency: string): number | null {
  try {
    return getCurrency(currency).minorUnit;
  } catch {
    return null;
  }
}

export function parseActualDate(value: number): string | null {
  if (!Number.isInteger(value)) {
    return null;
  }
  const match = ACTUAL_DATE_PATTERN.exec(String(value));
  if (!match) {
    return null;
  }
  try {
    return parseStatementDate(`${match[1]}-${match[2]}-${match[3]}`);
  } catch {
    return null;
  }
}

export function convertActualAmount(input: {
  amountTimes100: number;
  currency: string;
}): number | null {
  if (
    !Number.isSafeInteger(input.amountTimes100) ||
    input.amountTimes100 === 0
  ) {
    return null;
  }
  const minorUnit = currencyMinorUnit(input.currency);
  if (minorUnit === null) {
    return null;
  }
  const scale = minorUnit - 2;
  if (scale >= 0) {
    const minor = input.amountTimes100 * 10 ** scale;
    return Number.isSafeInteger(minor) ? minor : null;
  }
  const divisor = 10 ** -scale;
  if (input.amountTimes100 % divisor !== 0) {
    return null;
  }
  return input.amountTimes100 / divisor;
}

export function parseFireflyAmount(input: {
  amount: string;
  currency: string;
}): number | null {
  if (currencyMinorUnit(input.currency) === null) {
    return null;
  }
  try {
    return parseSignedMajorToMinor(input.amount, input.currency);
  } catch {
    return null;
  }
}

export function parseFireflyDate(value: string): string | null {
  const match = FIREFLY_DATE_PREFIX.exec(value.trim());
  if (!match?.[1]) {
    return null;
  }
  try {
    return parseStatementDate(match[1]);
  } catch {
    return null;
  }
}
