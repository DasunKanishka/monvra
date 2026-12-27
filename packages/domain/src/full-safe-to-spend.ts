import { parsePlanningDate } from './recurrence.js';

export type FullSafeToSpendInput = {
  unallocatedMinor: number;
  reservedMinor: number;
  unpaidBillsMinor: number;
  loanPaymentsDueMinor: number;
  goalContributionsMinor: number;
  coveredByEnvelopeMinor: number;
};

export type FullSafeToSpendResult = FullSafeToSpendInput & {
  planningCommitmentsMinor: number;
  planningPending: false;
  safeToSpendMinor: number;
};

export type SafeToSpendHorizon = {
  startOn: string;
  endOn: string;
};

function assertInteger(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

function lastDayOfMonth(todayOn: string): string {
  const year = Number(todayOn.slice(0, 4));
  const month = Number(todayOn.slice(5, 7));
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${todayOn.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

export function fullSafeToSpend(
  input: FullSafeToSpendInput,
): FullSafeToSpendResult {
  assertInteger(input.unallocatedMinor);
  assertInteger(input.reservedMinor);
  assertInteger(input.unpaidBillsMinor);
  assertInteger(input.loanPaymentsDueMinor);
  assertInteger(input.goalContributionsMinor);
  assertInteger(input.coveredByEnvelopeMinor);

  const grossCommitments =
    input.unpaidBillsMinor +
    input.loanPaymentsDueMinor +
    input.goalContributionsMinor;
  const planningCommitmentsMinor = Math.max(
    0,
    grossCommitments - input.coveredByEnvelopeMinor,
  );

  return {
    ...input,
    planningCommitmentsMinor,
    planningPending: false,
    safeToSpendMinor:
      input.unallocatedMinor + input.reservedMinor - planningCommitmentsMinor,
  };
}

export function safeToSpendHorizon(input: {
  todayOn: string;
  openPeriod: SafeToSpendHorizon | null;
}): SafeToSpendHorizon {
  if (input.openPeriod) {
    return {
      startOn: parsePlanningDate(input.openPeriod.startOn),
      endOn: parsePlanningDate(input.openPeriod.endOn),
    };
  }
  const todayOn = parsePlanningDate(input.todayOn);
  return {
    startOn: `${todayOn.slice(0, 7)}-01`,
    endOn: lastDayOfMonth(todayOn),
  };
}
