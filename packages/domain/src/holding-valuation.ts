import { QUANTITY_SCALE } from './quantity.js';
import type { UnitPriceRatio } from './security-price.js';

export type HoldingValuationInput = {
  securityId: string;
  remainingQuantityScale: number;
  remainingCostMinor: number;
  currency: string;
  price: UnitPriceRatio | null;
};

export type HoldingValuation =
  | {
      status: 'valued';
      marketValueMinor: number;
      unrealisedGainMinor: number;
      currency: string;
    }
  | {
      status: 'unvalued';
      remainingCostMinor: number;
      currency: string;
    };

export type AllocationInput =
  | {
      securityId: string;
      status: 'valued';
      marketValueMinor: number;
      currency: string;
    }
  | {
      securityId: string;
      status: 'unvalued';
      remainingCostMinor: number;
      currency: string;
    };

function divideHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const absNumerator = numerator < 0n ? -numerator : numerator;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = absNumerator / absDenominator;
  const remainder = absNumerator % absDenominator;
  const rounded = remainder * 2n >= absDenominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

export function valueHolding(input: HoldingValuationInput): HoldingValuation {
  if (!input.price) {
    return {
      status: 'unvalued',
      remainingCostMinor: input.remainingCostMinor,
      currency: input.currency,
    };
  }
  if (input.price.currency !== input.currency) {
    throw new Error('Price currency must match the holding currency');
  }
  const marketValueMinor = Number(
    divideHalfAwayFromZero(
      BigInt(input.remainingQuantityScale) * BigInt(input.price.numerator),
      BigInt(QUANTITY_SCALE) * BigInt(input.price.denominator),
    ),
  );
  return {
    status: 'valued',
    marketValueMinor,
    unrealisedGainMinor: marketValueMinor - input.remainingCostMinor,
    currency: input.currency,
  };
}

export function allocateHoldings(rows: AllocationInput[]): {
  valuedTotalMinor: number;
  rows: Array<
    | {
        securityId: string;
        status: 'valued';
        marketValueMinor: number;
        allocationBps: number;
      }
    | { securityId: string; status: 'unvalued' }
  >;
} {
  const valuedTotalMinor = rows.reduce((sum, row) => {
    return row.status === 'valued' ? sum + row.marketValueMinor : sum;
  }, 0);

  return {
    valuedTotalMinor,
    rows: rows.map((row) => {
      if (row.status === 'unvalued') {
        return { securityId: row.securityId, status: 'unvalued' as const };
      }
      const allocationBps =
        valuedTotalMinor === 0
          ? 0
          : Number(
              divideHalfAwayFromZero(
                BigInt(row.marketValueMinor) * 10_000n,
                BigInt(valuedTotalMinor),
              ),
            );
      return {
        securityId: row.securityId,
        status: 'valued' as const,
        marketValueMinor: row.marketValueMinor,
        allocationBps,
      };
    }),
  };
}
