import { getCurrency } from './currency.js';
import { createMoney, type Money } from './money.js';
import { invertRateRatio, type RateRatio, type RateSource } from './rate.js';

export type ConversionSnapshot = {
  original: Money;
  converted: Money;
  rate: RateRatio;
  source: RateSource;
  effectiveOn: string;
};

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

function divideHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator === 0n) {
    throw new Error('Rate ratio must use integers');
  }
  const negative = numerator < 0n !== denominator < 0n;
  const absNumerator = numerator < 0n ? -numerator : numerator;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = absNumerator / absDenominator;
  const remainder = absNumerator % absDenominator;
  const rounded = remainder * 2n >= absDenominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function orientRate(
  original: Money,
  targetCurrency: string,
  rate: RateRatio,
): RateRatio {
  if (
    rate.baseCurrency === original.currency &&
    rate.quoteCurrency === targetCurrency
  ) {
    return rate;
  }
  if (
    rate.baseCurrency === targetCurrency &&
    rate.quoteCurrency === original.currency
  ) {
    return invertRateRatio(rate);
  }
  throw new Error('Rate pair does not match the conversion currencies');
}

export function convertMoney(
  original: Money,
  targetCurrency: string,
  rate: RateRatio | null,
): Money {
  const source = getCurrency(original.currency);
  const target = getCurrency(targetCurrency);

  if (source.code === target.code) {
    return createMoney(original.amountMinor, target.code);
  }
  if (!rate) {
    throw new Error('No usable exchange rate');
  }

  const oriented = orientRate(original, target.code, rate);
  const numerator =
    BigInt(original.amountMinor) *
    BigInt(oriented.numerator) *
    pow10(target.minorUnit);
  const denominator = BigInt(oriented.denominator) * pow10(source.minorUnit);
  const convertedMinor = divideHalfAwayFromZero(numerator, denominator);
  if (
    convertedMinor > BigInt(Number.MAX_SAFE_INTEGER) ||
    convertedMinor < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new Error('Converted amount exceeds safe integer range');
  }
  return createMoney(Number(convertedMinor), target.code);
}

export function createConversionSnapshot(input: {
  original: Money;
  targetCurrency: string;
  rate: RateRatio | null;
  source: RateSource;
  effectiveOn: string;
}): ConversionSnapshot {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveOn)) {
    throw new Error('Effective date must be YYYY-MM-DD');
  }

  const converted = convertMoney(
    input.original,
    input.targetCurrency,
    input.rate,
  );
  const rate =
    input.original.currency === converted.currency
      ? {
          baseCurrency: input.original.currency,
          quoteCurrency: converted.currency,
          numerator: 1,
          denominator: 1,
        }
      : orientRate(input.original, converted.currency, input.rate!);

  return {
    original: createMoney(input.original.amountMinor, input.original.currency),
    converted,
    rate,
    source: input.source,
    effectiveOn: input.effectiveOn,
  };
}
