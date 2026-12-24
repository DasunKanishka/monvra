export type HoldingLot = {
  id: string;
  remainingQuantityScale: number;
  remainingCostMinor: number;
};

function divideHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator === 0n) {
    throw new Error('Lot quantity must be a positive integer');
  }
  const negative = numerator < 0n !== denominator < 0n;
  const absNumerator = numerator < 0n ? -numerator : numerator;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = absNumerator / absDenominator;
  const remainder = absNumerator % absDenominator;
  const rounded = remainder * 2n >= absDenominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function assertPositiveInteger(value: number, message: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(message);
  }
}

export function remainingQuantityScale(lots: HoldingLot[]): number {
  return lots.reduce((sum, lot) => sum + lot.remainingQuantityScale, 0);
}

export function consumeFifoLots(
  lots: HoldingLot[],
  sellQuantityScale: number,
): { consumedCostMinor: number; lots: HoldingLot[] } {
  assertPositiveInteger(
    sellQuantityScale,
    'Sell quantity must be a positive integer',
  );
  if (sellQuantityScale > remainingQuantityScale(lots)) {
    throw new Error('Sell quantity exceeds remaining holdings');
  }

  let remainingToSell = sellQuantityScale;
  let consumedCostMinor = 0;
  const nextLots: HoldingLot[] = [];

  for (const lot of lots) {
    if (remainingToSell === 0) {
      nextLots.push({ ...lot });
      continue;
    }
    if (lot.remainingQuantityScale <= remainingToSell) {
      consumedCostMinor += lot.remainingCostMinor;
      remainingToSell -= lot.remainingQuantityScale;
      continue;
    }

    const consumed = Number(
      divideHalfAwayFromZero(
        BigInt(lot.remainingCostMinor) * BigInt(remainingToSell),
        BigInt(lot.remainingQuantityScale),
      ),
    );
    consumedCostMinor += consumed;
    nextLots.push({
      id: lot.id,
      remainingQuantityScale: lot.remainingQuantityScale - remainingToSell,
      remainingCostMinor: lot.remainingCostMinor - consumed,
    });
    remainingToSell = 0;
  }

  return { consumedCostMinor, lots: nextLots };
}

export function applySplit(
  lots: HoldingLot[],
  numerator: number,
  denominator: number,
): HoldingLot[] {
  assertPositiveInteger(numerator, 'Split ratio must use positive integers');
  assertPositiveInteger(denominator, 'Split ratio must use positive integers');
  return lots.map((lot) => {
    const nextQuantity =
      (BigInt(lot.remainingQuantityScale) * BigInt(numerator)) /
      BigInt(denominator);
    if (
      (BigInt(lot.remainingQuantityScale) * BigInt(numerator)) %
        BigInt(denominator) !==
      0n
    ) {
      throw new Error('Split quantity must remain an integer scale unit');
    }
    const remainingQuantityScale = Number(nextQuantity);
    if (!Number.isSafeInteger(remainingQuantityScale)) {
      throw new Error('Split quantity exceeds safe integer range');
    }
    return {
      id: lot.id,
      remainingQuantityScale,
      remainingCostMinor: lot.remainingCostMinor,
    };
  });
}
