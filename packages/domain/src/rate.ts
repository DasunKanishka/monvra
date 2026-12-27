import { getCurrency } from './currency.js';
import type { CurrencyCode } from './money.js';

export type RateSource = 'manual' | 'user_override';

export type RateRatio = {
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  numerator: number;
  denominator: number;
};

export type DatedRate = RateRatio & {
  id?: string;
  source: RateSource;
  effectiveOn: string;
  recordedAt: string;
};

const RATE_PATTERN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;

function gcd(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a;
}

function assertSafeInteger(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error('Rate ratio exceeds safe integer range');
  }
}

export function reduceRatio(
  numerator: number,
  denominator: number,
): { numerator: number; denominator: number } {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new Error('Rate ratio must use integers');
  }
  if (numerator <= 0 || denominator <= 0) {
    throw new Error('Rate must be a positive decimal');
  }
  assertSafeInteger(numerator);
  assertSafeInteger(denominator);
  const divisor = gcd(numerator, denominator);
  return {
    numerator: numerator / divisor,
    denominator: denominator / divisor,
  };
}

export function parseRateDecimal(value: string): {
  numerator: number;
  denominator: number;
} {
  const match = RATE_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Rate must be a positive decimal');
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > 12) {
    throw new Error('Rate must be a positive decimal');
  }
  const denominator = 10 ** fraction.length;
  const numerator = Number(`${whole}${fraction}`);
  if (numerator === 0) {
    throw new Error('Rate must be a positive decimal');
  }
  return reduceRatio(numerator, denominator);
}

export function createRateRatio(
  baseCurrency: string,
  quoteCurrency: string,
  numerator: number,
  denominator: number,
): RateRatio {
  const base = getCurrency(baseCurrency);
  const quote = getCurrency(quoteCurrency);
  if (base.code === quote.code) {
    throw new Error('Rate pair must use two different currencies');
  }
  const reduced = reduceRatio(numerator, denominator);
  return {
    baseCurrency: base.code,
    quoteCurrency: quote.code,
    numerator: reduced.numerator,
    denominator: reduced.denominator,
  };
}

export function invertRateRatio(rate: RateRatio): RateRatio {
  return createRateRatio(
    rate.quoteCurrency,
    rate.baseCurrency,
    rate.denominator,
    rate.numerator,
  );
}

function isOnOrBefore(effectiveOn: string, asOf: string): boolean {
  return effectiveOn <= asOf;
}

function compareRates(left: DatedRate, right: DatedRate): number {
  if (left.effectiveOn !== right.effectiveOn) {
    return left.effectiveOn < right.effectiveOn ? -1 : 1;
  }
  if (left.recordedAt !== right.recordedAt) {
    return left.recordedAt < right.recordedAt ? -1 : 1;
  }
  return 0;
}

function latestMatching(
  rates: DatedRate[],
  baseCurrency: string,
  quoteCurrency: string,
  asOf: string,
): DatedRate | null {
  const matches = rates.filter(
    (rate) =>
      rate.baseCurrency === baseCurrency &&
      rate.quoteCurrency === quoteCurrency &&
      isOnOrBefore(rate.effectiveOn, asOf),
  );
  if (matches.length === 0) {
    return null;
  }
  return matches.reduce((latest, current) =>
    compareRates(current, latest) > 0 ? current : latest,
  );
}

export function selectRate(
  rates: DatedRate[],
  baseCurrency: string,
  quoteCurrency: string,
  asOf: string,
): DatedRate | null {
  getCurrency(baseCurrency);
  getCurrency(quoteCurrency);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    throw new Error('Effective date must be YYYY-MM-DD');
  }
  if (baseCurrency === quoteCurrency) {
    return null;
  }

  const direct = latestMatching(rates, baseCurrency, quoteCurrency, asOf);
  if (direct) {
    return direct;
  }

  const opposite = latestMatching(rates, quoteCurrency, baseCurrency, asOf);
  if (!opposite) {
    return null;
  }

  const inverted = invertRateRatio(opposite);
  return {
    ...opposite,
    ...inverted,
  };
}
