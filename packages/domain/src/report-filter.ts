import {
  expenseDeltaMinor,
  includeInIncomeExpenseReport,
  type ReportKind,
} from './report-inclusion.js';

export type ReportFilter = {
  fromOn: string;
  toOn: string;
  accountId?: string | null;
  categoryId?: string | null;
  tagId?: string | null;
};

export type ReportSplit = {
  categoryId: string;
  amountMinor: number;
};

export type ReportLine = {
  kind: ReportKind;
  postedOn: string;
  amountMinor: number;
  accountId: string;
  categoryId: string | null;
  tagIds: string[];
  splits: ReportSplit[];
  reversed: boolean;
  excludedFromReport: boolean;
};

export type CategorySpendRow = {
  categoryId: string;
  spentMinor: number;
};

function categoryParts(
  line: ReportLine,
): Array<{ categoryId: string | null; amountMinor: number }> {
  if (line.splits.length > 0) {
    return line.splits.map((split) => ({
      categoryId: split.categoryId,
      amountMinor: split.amountMinor,
    }));
  }
  return [{ categoryId: line.categoryId, amountMinor: line.amountMinor }];
}

export function matchesReportFilter(
  line: ReportLine,
  filter: ReportFilter,
): boolean {
  if (line.postedOn < filter.fromOn || line.postedOn > filter.toOn) {
    return false;
  }
  if (filter.accountId && line.accountId !== filter.accountId) {
    return false;
  }
  if (filter.tagId && !line.tagIds.includes(filter.tagId)) {
    return false;
  }
  if (filter.categoryId) {
    return categoryParts(line).some(
      (part) => part.categoryId === filter.categoryId,
    );
  }
  return true;
}

function filteredAmountMinor(line: ReportLine, filter: ReportFilter): number {
  if (!filter.categoryId) {
    return line.amountMinor;
  }
  return categoryParts(line)
    .filter((part) => part.categoryId === filter.categoryId)
    .reduce((sum, part) => sum + part.amountMinor, 0);
}

export function incomeExpenseTotals(
  lines: ReportLine[],
  filter: ReportFilter,
): { incomeMinor: number; expenseMinor: number; netMinor: number } {
  let incomeMinor = 0;
  let expenseMinor = 0;

  for (const line of lines) {
    if (
      !includeInIncomeExpenseReport(line) ||
      !matchesReportFilter(line, filter)
    ) {
      continue;
    }
    const amountMinor = filteredAmountMinor(line, filter);
    if (line.kind === 'income') {
      incomeMinor += amountMinor;
    } else if (line.kind === 'expense' || line.kind === 'refund') {
      expenseMinor += expenseDeltaMinor(line.kind, amountMinor);
    }
  }

  return {
    incomeMinor,
    expenseMinor,
    netMinor: incomeMinor - expenseMinor,
  };
}

export function spendByCategory(
  lines: ReportLine[],
  filter: ReportFilter,
): { categories: CategorySpendRow[]; uncategorisedMinor: number } {
  const spent = new Map<string, number>();
  let uncategorisedMinor = 0;

  for (const line of lines) {
    if (
      !includeInIncomeExpenseReport(line) ||
      !matchesReportFilter(line, filter) ||
      (line.kind !== 'expense' && line.kind !== 'refund')
    ) {
      continue;
    }
    for (const part of categoryParts(line)) {
      if (filter.categoryId && part.categoryId !== filter.categoryId) {
        continue;
      }
      const delta = expenseDeltaMinor(line.kind, part.amountMinor);
      if (part.categoryId === null) {
        uncategorisedMinor += delta;
        continue;
      }
      spent.set(part.categoryId, (spent.get(part.categoryId) ?? 0) + delta);
    }
  }

  return {
    categories: [...spent.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([categoryId, spentMinor]) => ({ categoryId, spentMinor })),
    uncategorisedMinor,
  };
}
