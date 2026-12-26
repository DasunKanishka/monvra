export type GoalContributionStatus = 'posted' | 'reversed' | 'draft';

export type GoalContribution = {
  amountMinor: number;
  status: GoalContributionStatus;
};

export type GoalProgressInput = {
  targetMinor: number;
  plannedContributionMinor: number;
  contributions: GoalContribution[];
};

export type GoalProgressResult = {
  targetMinor: number;
  plannedContributionMinor: number;
  progressMinor: number;
  remainingMinor: number;
  balanceDeltaMinor: 0;
  journal: null;
};

function assertIntegerMinor(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

export function goalProgress(input: GoalProgressInput): GoalProgressResult {
  assertIntegerMinor(input.targetMinor);
  assertIntegerMinor(input.plannedContributionMinor);
  let progressMinor = 0;
  for (const contribution of input.contributions) {
    assertIntegerMinor(contribution.amountMinor);
    if (contribution.status === 'posted') {
      progressMinor += contribution.amountMinor;
    }
  }
  return {
    targetMinor: input.targetMinor,
    plannedContributionMinor: input.plannedContributionMinor,
    progressMinor,
    remainingMinor: input.targetMinor - progressMinor,
    balanceDeltaMinor: 0,
    journal: null,
  };
}
