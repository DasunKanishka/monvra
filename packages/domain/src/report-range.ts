import {
  expenseDeltaMinor,
  includeInIncomeExpenseReport,
} from './report-inclusion.js';
import {
  matchesReportFilter,
  type ReportFilter,
  type ReportLine,
} from './report-filter.js';

export type HeatmapCell = {
  on: string;
  expenseMinor: number;
};

function parseDateOnly(dateOn: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOn);
  if (!match) {
    throw new Error('Date must use YYYY-MM-DD');
  }
  return new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
}

function formatDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function addReportDays(dateOn: string, delta: number): string {
  const next = parseDateOnly(dateOn);
  next.setUTCDate(next.getUTCDate() + delta);
  return formatDateOnly(next);
}

export function inclusiveReportDays(fromOn: string, toOn: string): number {
  const start = parseDateOnly(fromOn).getTime();
  const end = parseDateOnly(toOn).getTime();
  if (end < start) {
    throw new Error('Report range is inverted');
  }
  return Math.round((end - start) / 86_400_000) + 1;
}

export function currentMonthRange(todayOn: string): {
  fromOn: string;
  toOn: string;
} {
  const today = parseDateOnly(todayOn);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const fromOn = formatDateOnly(new Date(Date.UTC(year, month, 1)));
  const toOn = formatDateOnly(new Date(Date.UTC(year, month + 1, 0)));
  return { fromOn, toOn };
}

export function previousEqualLengthRange(range: {
  fromOn: string;
  toOn: string;
}): { fromOn: string; toOn: string } {
  const days = inclusiveReportDays(range.fromOn, range.toOn);
  const toOn = addReportDays(range.fromOn, -1);
  const fromOn = addReportDays(toOn, -(days - 1));
  return { fromOn, toOn };
}

export function compareReportRanges(input: {
  currentMinor: number;
  previousMinor: number;
}): { currentMinor: number; previousMinor: number; deltaMinor: number } {
  if (
    !Number.isInteger(input.currentMinor) ||
    !Number.isInteger(input.previousMinor)
  ) {
    throw new Error('Comparison amounts must use integer minor units');
  }
  return {
    currentMinor: input.currentMinor,
    previousMinor: input.previousMinor,
    deltaMinor: input.currentMinor - input.previousMinor,
  };
}

export function dailyExpenseHeatmap(
  lines: ReportLine[],
  filter: ReportFilter,
): HeatmapCell[] {
  const spent = new Map<string, number>();
  for (let on = filter.fromOn; on <= filter.toOn; on = addReportDays(on, 1)) {
    spent.set(on, 0);
  }

  for (const line of lines) {
    if (
      !includeInIncomeExpenseReport(line) ||
      !matchesReportFilter(line, filter) ||
      (line.kind !== 'expense' && line.kind !== 'refund')
    ) {
      continue;
    }
    const current = spent.get(line.postedOn);
    if (current === undefined) {
      continue;
    }
    spent.set(
      line.postedOn,
      current + expenseDeltaMinor(line.kind, line.amountMinor),
    );
  }

  return [...spent.entries()].map(([on, expenseMinor]) => ({
    on,
    expenseMinor,
  }));
}
