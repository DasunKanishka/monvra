const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type BudgetPeriodBounds = {
  startOn: string;
  endOn: string;
};

export function parseBudgetDate(value: string): string {
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Budget date is invalid');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new Error('Budget date is invalid');
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function assertPeriodBounds(startOn: string, endOn: string): void {
  const start = parseBudgetDate(startOn);
  const end = parseBudgetDate(endOn);
  if (end < start) {
    throw new Error('Budget period end must be on or after the start');
  }
}

export function periodsOverlap(
  left: BudgetPeriodBounds,
  right: BudgetPeriodBounds,
): boolean {
  assertPeriodBounds(left.startOn, left.endOn);
  assertPeriodBounds(right.startOn, right.endOn);
  return left.startOn <= right.endOn && right.startOn <= left.endOn;
}

export function assertNonOverlappingPeriods(
  existing: BudgetPeriodBounds[],
  next: BudgetPeriodBounds,
): void {
  assertPeriodBounds(next.startOn, next.endOn);
  for (const period of existing) {
    if (periodsOverlap(period, next)) {
      throw new Error('Budget periods must not overlap');
    }
  }
}
