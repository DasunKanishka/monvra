import type { BudgetActivityLine } from './budget-activity.js';
import type { BudgetPeriodBounds } from './budget-period.js';

export type WatchlistActivityLine = BudgetActivityLine & {
  tagIds: string[];
  payee: string;
  merchantName?: string | null;
};

export type WatchlistFilter = {
  tagId?: string | null;
  categoryId?: string | null;
  payee?: string | null;
};

function normalisePayee(value: string): string {
  return value.trim().toLowerCase();
}

function categoryMatches(
  line: WatchlistActivityLine,
  categoryId: string,
): boolean {
  if (line.splits.length > 0) {
    return line.splits.some((split) => split.categoryId === categoryId);
  }
  return line.categoryId === categoryId;
}

export function matchesWatchlist(
  line: WatchlistActivityLine,
  filter: WatchlistFilter,
): boolean {
  if (line.reversed) {
    return false;
  }
  if (filter.tagId && !line.tagIds.includes(filter.tagId)) {
    return false;
  }
  if (filter.categoryId && !categoryMatches(line, filter.categoryId)) {
    return false;
  }
  if (filter.payee) {
    const wanted = normalisePayee(filter.payee);
    const payeeMatches = normalisePayee(line.payee) === wanted;
    const merchantMatches =
      Boolean(line.merchantName) &&
      normalisePayee(line.merchantName ?? '') === wanted;
    if (!payeeMatches && !merchantMatches) {
      return false;
    }
  }
  return Boolean(filter.tagId || filter.categoryId || filter.payee);
}

export function watchlistPeriodTotal(
  lines: WatchlistActivityLine[],
  filter: WatchlistFilter,
  period: BudgetPeriodBounds,
): number {
  let total = 0;
  for (const line of lines) {
    if (line.postedOn < period.startOn || line.postedOn > period.endOn) {
      continue;
    }
    if (!matchesWatchlist(line, filter)) {
      continue;
    }
    if (line.kind === 'expense') {
      total += line.amountMinor;
    }
    if (line.kind === 'refund') {
      total -= line.amountMinor;
    }
  }
  return total;
}

export function watchlistBreached(
  totalMinor: number,
  periodAmountMinor: number | null,
): boolean {
  if (periodAmountMinor === null) {
    return false;
  }
  if (!Number.isInteger(totalMinor) || !Number.isInteger(periodAmountMinor)) {
    throw new Error('Amount must use integer minor units');
  }
  return totalMinor > periodAmountMinor;
}
