export type SafeToSpendInput = {
  postedIncomeMinor: number;
  allocatedMinor: number;
  rolloverMinor: number;
  spentMinor: number;
  envelopeAvailableMinor: number[];
};

export type SafeToSpendResult = {
  postedIncomeMinor: number;
  allocatedMinor: number;
  rolloverMinor: number;
  spentMinor: number;
  unallocatedMinor: number;
  reservedMinor: number;
  planningCommitmentsMinor: number;
  planningPending: true;
  safeToSpendMinor: number;
};

function assertInteger(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

export function safeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  assertInteger(input.postedIncomeMinor);
  assertInteger(input.allocatedMinor);
  assertInteger(input.rolloverMinor);
  assertInteger(input.spentMinor);
  for (const available of input.envelopeAvailableMinor) {
    assertInteger(available);
  }

  const reservedMinor = input.envelopeAvailableMinor.reduce(
    (sum, available) => sum + (available > 0 ? available : 0),
    0,
  );
  const unallocatedMinor = input.postedIncomeMinor - input.allocatedMinor;

  return {
    postedIncomeMinor: input.postedIncomeMinor,
    allocatedMinor: input.allocatedMinor,
    rolloverMinor: input.rolloverMinor,
    spentMinor: input.spentMinor,
    unallocatedMinor,
    reservedMinor,
    planningCommitmentsMinor: 0,
    planningPending: true,
    safeToSpendMinor: unallocatedMinor + reservedMinor,
  };
}
