import { nextDueDate } from './recurrence.js';

export type LongTermCashKind =
  'income' | 'expense' | 'transfer' | 'card_payment';

export type StartingCashBalance = {
  id: string;
  amountMinor: number;
  currency: string;
  convertedMinor: number | null;
};

export type StartingHolding = {
  id: string;
  name: string;
  valued: boolean;
  marketValueMinor: number | null;
  currency: string;
  convertedMinor: number | null;
  settlementAccountId: string;
};

export type StartingPot = {
  startPotMinor: number;
  unvaluedHoldings: Array<{ id: string; name: string }>;
  journal: null;
};

export type PostedCashFlowRow = {
  postedOn: string;
  kind: LongTermCashKind;
  amountMinor: number;
  reversed: boolean;
  excludedFromReport: boolean;
};

export type PostedCashFlowAverage = {
  monthlyIncomeMinor: number;
  monthlySpendingMinor: number;
  completeMonthCount: number;
};

export type LongTermDebt = {
  paymentMinor: number;
  nextDueOn: string;
  termsMissing?: boolean;
  remainingMinor?: number;
};

export type PercentilePathInput = {
  seed: number;
  pathCount: 1000;
  todayOn: string;
  endOn: string;
  startPotMinor: number;
  monthlyIncomeMinor: number;
  monthlySpendingMinor: number;
  returnBps: number;
  volatilityBps: number;
  inflationBps: number;
  debts: LongTermDebt[];
  kind?: 'goal' | 'retirement';
  retirementOn?: string;
  retirementIncomeMinor?: number;
  retirementSpendingMinor?: number;
};

export type PercentilePaths = {
  startPotMinor: number;
  p10Minor: number[];
  p50Minor: number[];
  p90Minor: number[];
  journal: null;
};

function assertIntegerMinor(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

function convertedOrFail(
  currency: string,
  runCurrency: string,
  amountMinor: number,
  convertedMinor: number | null,
): number {
  assertIntegerMinor(amountMinor);
  if (currency === runCurrency) {
    return amountMinor;
  }
  if (convertedMinor === null) {
    throw new Error('Missing FX rate for a foreign amount');
  }
  assertIntegerMinor(convertedMinor);
  return convertedMinor;
}

export function assembleStartingPot(input: {
  runCurrency: string;
  cashAndBank: StartingCashBalance[];
  holdings: StartingHolding[];
}): StartingPot {
  let startPotMinor = 0;
  for (const balance of input.cashAndBank) {
    startPotMinor += convertedOrFail(
      balance.currency,
      input.runCurrency,
      balance.amountMinor,
      balance.convertedMinor,
    );
  }

  const unvaluedHoldings: Array<{ id: string; name: string }> = [];
  for (const holding of input.holdings) {
    if (!holding.valued || holding.marketValueMinor === null) {
      unvaluedHoldings.push({ id: holding.id, name: holding.name });
      continue;
    }
    startPotMinor += convertedOrFail(
      holding.currency,
      input.runCurrency,
      holding.marketValueMinor,
      holding.convertedMinor,
    );
  }

  return { startPotMinor, unvaluedHoldings, journal: null };
}

function parsePlanningDateSafe(isoDate: string): void {
  parseYearMonth(isoDate);
}

function parseYearMonth(isoDate: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error('Date must be YYYY-MM-DD');
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

function addMonths(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const index = monthIndex(year, month) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function divideHalfAwayFromZero(
  numerator: number,
  denominator: number,
): number {
  const negative = numerator < 0 !== denominator < 0;
  const absNumerator = Math.abs(numerator);
  const absDenominator = Math.abs(denominator);
  const quotient = Math.trunc(absNumerator / absDenominator);
  const remainder = absNumerator % absDenominator;
  const rounded = remainder * 2 >= absDenominator ? quotient + 1 : quotient;
  return negative ? -rounded : rounded;
}

function includedCashFlow(row: PostedCashFlowRow): boolean {
  if (row.reversed || row.excludedFromReport) {
    return false;
  }
  return row.kind === 'income' || row.kind === 'expense';
}

export function averagePostedCashFlow(input: {
  todayOn: string;
  overrideIncomeMinor: number | null;
  overrideSpendingMinor: number | null;
  rows: PostedCashFlowRow[];
}): PostedCashFlowAverage {
  if (input.overrideIncomeMinor !== null) {
    assertIntegerMinor(input.overrideIncomeMinor);
  }
  if (input.overrideSpendingMinor !== null) {
    assertIntegerMinor(input.overrideSpendingMinor);
  }

  const today = parseYearMonth(input.todayOn);
  const lastComplete = addMonths(today.year, today.month, -1);
  const windowStart = addMonths(lastComplete.year, lastComplete.month, -11);
  const lastCompleteIndex = monthIndex(lastComplete.year, lastComplete.month);
  const windowStartIndex = monthIndex(windowStart.year, windowStart.month);

  const included = input.rows.filter(includedCashFlow);
  let earliestIndex: number | null = null;
  for (const row of included) {
    assertIntegerMinor(row.amountMinor);
    const posted = parseYearMonth(row.postedOn);
    const index = monthIndex(posted.year, posted.month);
    if (index > lastCompleteIndex) {
      continue;
    }
    earliestIndex =
      earliestIndex === null ? index : Math.min(earliestIndex, index);
  }

  const historyStartIndex =
    earliestIndex === null
      ? lastCompleteIndex + 1
      : Math.max(earliestIndex, windowStartIndex);
  const completeMonthCount =
    earliestIndex === null
      ? 0
      : Math.max(0, lastCompleteIndex - historyStartIndex + 1);

  if (
    completeMonthCount < 3 &&
    (input.overrideIncomeMinor === null || input.overrideSpendingMinor === null)
  ) {
    throw new Error(
      'Fewer than 3 complete months of posted history exist; overrides are required',
    );
  }

  let incomeMinor = 0;
  let spendingMinor = 0;
  for (const row of included) {
    const posted = parseYearMonth(row.postedOn);
    const index = monthIndex(posted.year, posted.month);
    if (index < windowStartIndex || index > lastCompleteIndex) {
      continue;
    }
    if (row.kind === 'income') {
      incomeMinor += row.amountMinor;
    } else {
      spendingMinor += row.amountMinor;
    }
  }

  const divisor =
    completeMonthCount >= 3 ? Math.min(12, completeMonthCount) : 1;
  return {
    monthlyIncomeMinor:
      input.overrideIncomeMinor ?? divideHalfAwayFromZero(incomeMinor, divisor),
    monthlySpendingMinor:
      input.overrideSpendingMinor ??
      divideHalfAwayFromZero(spendingMinor, divisor),
    completeMonthCount,
  };
}

function daysBetween(startOn: string, endOn: string): number {
  const startMs = Date.parse(`${startOn}T00:00:00.000Z`);
  const endMs = Date.parse(`${endOn}T00:00:00.000Z`);
  return Math.round((endMs - startMs) / 86_400_000);
}

function monthCount(todayOn: string, endOn: string): number {
  const today = parseYearMonth(todayOn);
  const end = parseYearMonth(endOn);
  const months =
    monthIndex(end.year, end.month) - monthIndex(today.year, today.month);
  return Math.max(1, months);
}

export function elapsedSimulationYears(pathLength: number): number {
  return Math.max(0, Math.floor(pathLength / 12));
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next ^= next + Math.imul(next ^ (next >>> 7), 61 | next);
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function inflateMinor(
  amountMinor: number,
  inflationBps: number,
  years: number,
) {
  let value = amountMinor;
  for (let year = 0; year < years; year += 1) {
    value = divideHalfAwayFromZero(value * (10_000 + inflationBps), 10_000);
  }
  return value;
}

function roundHalfAwayFromZero(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

function percentileValue(sorted: number[], percentile: number): number {
  const rank = Math.max(1, Math.ceil((percentile / 100) * sorted.length));
  return sorted[rank - 1]!;
}

function debtPaymentForMonth(
  debts: Array<LongTermDebt & { dueOn: string; remainingMinor?: number }>,
  monthStartOn: string,
  monthEndOn: string,
): number {
  let total = 0;
  for (const debt of debts) {
    if (debt.remainingMinor !== undefined && debt.remainingMinor <= 0) {
      continue;
    }
    while (debt.dueOn < monthStartOn) {
      debt.dueOn = nextDueDate(debt.dueOn, 'monthly');
    }
    while (debt.dueOn >= monthStartOn && debt.dueOn <= monthEndOn) {
      if (debt.remainingMinor !== undefined && debt.remainingMinor <= 0) {
        break;
      }
      const paymentMinor =
        debt.remainingMinor === undefined
          ? debt.paymentMinor
          : Math.min(debt.paymentMinor, debt.remainingMinor);
      total += paymentMinor;
      if (debt.remainingMinor !== undefined) {
        debt.remainingMinor -= paymentMinor;
      }
      debt.dueOn = nextDueDate(debt.dueOn, 'monthly');
    }
  }
  return total;
}

function usesRetirementCashFlow(
  monthStartOn: string,
  retirementOn: string | undefined,
): boolean {
  return Boolean(
    retirementOn && monthStartOn.slice(0, 7) >= retirementOn.slice(0, 7),
  );
}

function monthBounds(
  todayOn: string,
  monthOffset: number,
): { startOn: string; endOn: string } {
  const today = parseYearMonth(todayOn);
  const start = addMonths(today.year, today.month, monthOffset);
  const next = addMonths(start.year, start.month, 1);
  const startOn = `${String(start.year).padStart(4, '0')}-${String(start.month).padStart(2, '0')}-01`;
  const endDate = new Date(Date.UTC(next.year, next.month - 1, 0));
  const endOn = endDate.toISOString().slice(0, 10);
  return { startOn, endOn };
}

export function percentilePaths(input: PercentilePathInput): PercentilePaths {
  if (input.pathCount !== 1000) {
    throw new Error('Path count must be 1000');
  }
  if (!Number.isInteger(input.seed)) {
    throw new Error('Seed must be an integer');
  }
  assertIntegerMinor(input.startPotMinor);
  assertIntegerMinor(input.monthlyIncomeMinor);
  assertIntegerMinor(input.monthlySpendingMinor);
  if (daysBetween(input.todayOn, input.endOn) > 50 * 365 + 12) {
    throw new Error('End date is more than 50 years from today');
  }
  for (const debt of input.debts) {
    if (debt.termsMissing) {
      throw new Error('Card terms are missing');
    }
    assertIntegerMinor(debt.paymentMinor);
    if (debt.remainingMinor !== undefined) {
      assertIntegerMinor(debt.remainingMinor);
    }
  }
  if (input.kind === 'retirement') {
    if (!input.retirementOn || input.retirementSpendingMinor == null) {
      throw new Error(
        'Retirement scenario needs a retirement date and spending',
      );
    }
    parsePlanningDateSafe(input.retirementOn);
    assertIntegerMinor(input.retirementSpendingMinor);
    if (input.retirementIncomeMinor != null) {
      assertIntegerMinor(input.retirementIncomeMinor);
    }
  }

  const months = monthCount(input.todayOn, input.endOn);
  const paths: number[][] = Array.from({ length: input.pathCount }, () => []);
  const rand = mulberry32(input.seed);
  const monthlyMean = input.returnBps / 10_000 / 12;
  const monthlyVol = input.volatilityBps / 10_000 / Math.sqrt(12);

  for (let path = 0; path < input.pathCount; path += 1) {
    let pot = input.startPotMinor;
    const debts = input.debts.map((debt) => ({
      ...debt,
      dueOn: debt.nextDueOn < input.todayOn ? input.todayOn : debt.nextDueOn,
    }));
    for (let month = 0; month < months; month += 1) {
      const yearsElapsed = Math.floor(month / 12);
      const bounds = monthBounds(input.todayOn, month);
      const retired =
        input.kind === 'retirement' &&
        usesRetirementCashFlow(bounds.startOn, input.retirementOn);
      const income = inflateMinor(
        retired ? (input.retirementIncomeMinor ?? 0) : input.monthlyIncomeMinor,
        input.inflationBps,
        yearsElapsed,
      );
      const spending = inflateMinor(
        retired
          ? (input.retirementSpendingMinor ?? 0)
          : input.monthlySpendingMinor,
        input.inflationBps,
        yearsElapsed,
      );
      pot += income;
      pot -= spending;
      pot -= debtPaymentForMonth(debts, bounds.startOn, bounds.endOn);
      const shock = monthlyMean + monthlyVol * gaussian(rand);
      pot = roundHalfAwayFromZero(pot * (1 + shock));
      paths[path]!.push(pot);
    }
  }

  const p10Minor: number[] = [];
  const p50Minor: number[] = [];
  const p90Minor: number[] = [];
  for (let month = 0; month < months; month += 1) {
    const values = paths.map((path) => path[month]!).sort((a, b) => a - b);
    p10Minor.push(percentileValue(values, 10));
    p50Minor.push(percentileValue(values, 50));
    p90Minor.push(percentileValue(values, 90));
  }

  return {
    startPotMinor: input.startPotMinor,
    p10Minor,
    p50Minor,
    p90Minor,
    journal: null,
  };
}

export type HistoricalPoint = {
  on: string;
  valueMinor: number;
};

export type HistoricalFill =
  | { status: 'unavailable' }
  | {
      status: 'available';
      returnBps: number;
      volatilityBps: number;
      label: 'past-performance';
    };

export function fillHistoricalAssumptions(
  points: HistoricalPoint[],
): HistoricalFill {
  if (points.length < 4) {
    return { status: 'unavailable' };
  }
  const monthlyReturns: number[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    assertIntegerMinor(previous.valueMinor);
    assertIntegerMinor(current.valueMinor);
    if (previous.valueMinor === 0) {
      return { status: 'unavailable' };
    }
    monthlyReturns.push(
      (current.valueMinor - previous.valueMinor) / previous.valueMinor,
    );
  }
  const mean =
    monthlyReturns.reduce((sum, value) => sum + value, 0) /
    monthlyReturns.length;
  const variance =
    monthlyReturns.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    monthlyReturns.length;
  return {
    status: 'available',
    returnBps: Math.round(mean * 12 * 10_000),
    volatilityBps: Math.round(Math.sqrt(variance) * Math.sqrt(12) * 10_000),
    label: 'past-performance',
  };
}

export function applyAssumptionOverrides(
  filled: HistoricalFill,
  overrides: { returnBps: number; volatilityBps: number },
): { returnBps: number; volatilityBps: number } {
  if (!Number.isInteger(overrides.returnBps)) {
    throw new Error('Return must use integer basis points');
  }
  if (
    !Number.isInteger(overrides.volatilityBps) ||
    overrides.volatilityBps < 0
  ) {
    throw new Error('Volatility must use integer basis points');
  }
  if (filled.status === 'unavailable') {
    return overrides;
  }
  return overrides;
}

export function scoreGoalSuccess(input: {
  potMinor: number;
  targetMinor: number;
  inflationBps: number;
  years: number;
}): boolean {
  assertIntegerMinor(input.potMinor);
  assertIntegerMinor(input.targetMinor);
  const inflatedTarget = inflateMinor(
    input.targetMinor,
    input.inflationBps,
    input.years,
  );
  return input.potMinor >= inflatedTarget;
}

export function scoreRetirementSuccess(input: {
  potsMinor: number[];
  retirementIncomeMinor: number | null;
}): { success: boolean; retirementIncomeMinor: number } {
  const retirementIncomeMinor = input.retirementIncomeMinor ?? 0;
  assertIntegerMinor(retirementIncomeMinor);
  return {
    success: input.potsMinor.every((pot) => pot >= 0),
    retirementIncomeMinor,
  };
}

export function suggestTenthPercentileGap(
  input: PercentilePathInput & {
    kind: 'goal' | 'retirement';
    targetMinor?: number;
  },
): {
  extraMonthlyContributionMinor: number;
  incomeIncreaseMinor: number;
  spendingReductionMinor: number;
  journal: null;
} {
  const succeeds = (extraMinor: number): boolean => {
    const pathInput: PercentilePathInput = {
      ...input,
      monthlyIncomeMinor: input.monthlyIncomeMinor + extraMinor,
    };
    if (input.kind === 'retirement') {
      pathInput.retirementIncomeMinor =
        (input.retirementIncomeMinor ?? 0) + extraMinor;
    }
    const paths = percentilePaths(pathInput);
    if (input.kind === 'goal') {
      const targetMinor = input.targetMinor ?? 0;
      return scoreGoalSuccess({
        potMinor: paths.p10Minor[paths.p10Minor.length - 1] ?? 0,
        targetMinor,
        inflationBps: input.inflationBps,
        years: elapsedSimulationYears(paths.p10Minor.length),
      });
    }
    return scoreRetirementSuccess({
      potsMinor: paths.p10Minor,
      retirementIncomeMinor: (input.retirementIncomeMinor ?? 0) + extraMinor,
    }).success;
  };

  if (succeeds(0)) {
    return {
      extraMonthlyContributionMinor: 0,
      incomeIncreaseMinor: 0,
      spendingReductionMinor: 0,
      journal: null,
    };
  }

  let low = 0;
  let high = Math.max(
    1,
    input.monthlySpendingMinor + (input.targetMinor ?? 0) + 1,
  );
  while (!succeeds(high) && high < 1_000_000_000_000) {
    high *= 2;
  }
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (succeeds(mid)) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }

  return {
    extraMonthlyContributionMinor: low,
    incomeIncreaseMinor: low,
    spendingReductionMinor: low,
    journal: null,
  };
}
