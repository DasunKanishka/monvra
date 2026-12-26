import type { BudgetPeriodBounds } from './budget-period.js';

export type BudgetActivityKind =
  | 'income'
  | 'expense'
  | 'refund'
  | 'transfer'
  | 'card_payment'
  | 'opening_balance';

export type BudgetActivitySplit = {
  categoryId: string;
  amountMinor: number;
};

export type BudgetActivityLine = {
  kind: BudgetActivityKind;
  postedOn: string;
  amountMinor: number;
  categoryId: string | null;
  splits: BudgetActivitySplit[];
  reversed: boolean;
  excludedFromBudget: boolean;
};

function inPeriod(
  line: BudgetActivityLine,
  period: BudgetPeriodBounds,
): boolean {
  return line.postedOn >= period.startOn && line.postedOn <= period.endOn;
}

function countsTowardBudget(line: BudgetActivityLine): boolean {
  return !line.reversed && !line.excludedFromBudget;
}

function categoryAmounts(
  line: BudgetActivityLine,
): Array<{ categoryId: string | null; amountMinor: number }> {
  if (line.splits.length > 0) {
    return line.splits.map((split) => ({
      categoryId: split.categoryId,
      amountMinor: split.amountMinor,
    }));
  }
  return [{ categoryId: line.categoryId, amountMinor: line.amountMinor }];
}

export function spentForCategory(
  lines: BudgetActivityLine[],
  categoryId: string,
  period: BudgetPeriodBounds,
): number {
  let spent = 0;
  for (const line of lines) {
    if (!inPeriod(line, period) || !countsTowardBudget(line)) {
      continue;
    }
    if (line.kind !== 'expense' && line.kind !== 'refund') {
      continue;
    }
    for (const part of categoryAmounts(line)) {
      if (part.categoryId !== categoryId) {
        continue;
      }
      spent += line.kind === 'refund' ? -part.amountMinor : part.amountMinor;
    }
  }
  return spent;
}

export function uncategorisedSpentMinor(
  lines: BudgetActivityLine[],
  period: BudgetPeriodBounds,
): number {
  let spent = 0;
  for (const line of lines) {
    if (!inPeriod(line, period) || !countsTowardBudget(line)) {
      continue;
    }
    if (line.kind !== 'expense' && line.kind !== 'refund') {
      continue;
    }
    if (line.splits.length > 0) {
      continue;
    }
    if (line.categoryId !== null) {
      continue;
    }
    spent += line.kind === 'refund' ? -line.amountMinor : line.amountMinor;
  }
  return spent;
}

export function postedIncomeMinor(
  lines: BudgetActivityLine[],
  period: BudgetPeriodBounds,
): number {
  let income = 0;
  for (const line of lines) {
    if (!inPeriod(line, period) || !countsTowardBudget(line)) {
      continue;
    }
    if (line.kind === 'income') {
      income += line.amountMinor;
    }
  }
  return income;
}
