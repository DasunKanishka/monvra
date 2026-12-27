import { getCurrency } from './currency.js';
import { reduceRatio } from './rate.js';

export type SecurityPriceSource = 'manual' | 'csv_import';

export type UnitPriceRatio = {
  numerator: number;
  denominator: number;
  currency: string;
};

export type DatedSecurityPrice = UnitPriceRatio & {
  securityId: string;
  effectiveOn: string;
  source: SecurityPriceSource;
  recordedAt: string;
};

const PRICE_PATTERN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;

export function parseUnitPriceDecimal(
  value: string,
  currency: string,
): UnitPriceRatio {
  const match = PRICE_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Price must be a positive decimal');
  }
  const minorUnit = getCurrency(currency).minorUnit;
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > 12) {
    throw new Error('Price must be a positive decimal');
  }

  let numerator: number;
  let denominator: number;
  if (fraction.length <= minorUnit) {
    const padded = fraction.padEnd(minorUnit, '0');
    numerator = Number(`${whole}${padded}`);
    denominator = 1;
  } else {
    numerator = Number(`${whole}${fraction}`);
    denominator = 10 ** (fraction.length - minorUnit);
  }

  if (!Number.isSafeInteger(numerator) || numerator <= 0) {
    throw new Error('Price must be a positive decimal');
  }

  const reduced = reduceRatio(numerator, denominator);
  return {
    numerator: reduced.numerator,
    denominator: reduced.denominator,
    currency,
  };
}

export function selectSecurityPrice(
  prices: DatedSecurityPrice[],
  securityId: string,
  onDate: string,
): DatedSecurityPrice | null {
  const eligible = prices
    .filter(
      (price) => price.securityId === securityId && price.effectiveOn <= onDate,
    )
    .sort((left, right) => {
      if (left.effectiveOn !== right.effectiveOn) {
        return left.effectiveOn < right.effectiveOn ? 1 : -1;
      }
      return left.recordedAt < right.recordedAt ? 1 : -1;
    });
  return eligible[0] ?? null;
}
