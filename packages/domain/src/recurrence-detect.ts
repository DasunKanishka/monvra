import { normaliseMerchantText } from './merchant.js';
import {
  nextDueDate,
  parsePlanningDate,
  type RecurrenceCadence,
} from './recurrence.js';

export type RecurrenceHistoryKind =
  | 'expense'
  | 'transfer'
  | 'card_payment'
  | 'income'
  | 'refund'
  | 'opening_balance';

export type RecurrenceHistoryRow = {
  id: string;
  postedOn: string;
  amountMinor: number;
  currency: string;
  kind: RecurrenceHistoryKind;
  merchantId: string | null;
  merchantName: string | null;
  payee: string;
  categoryId: string | null;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  sourceAccountName: string | null;
  destinationAccountName: string | null;
  reversed: boolean;
};

export type RecurrenceCandidate = {
  id: string;
  groupKey: string;
  name: string;
  kind: 'expense' | 'transfer' | 'card_payment';
  cadence: RecurrenceCadence;
  amountMinor: number;
  currency: string;
  evidenceIds: string[];
  nextDueOn: string;
  categoryId: string | null;
  sourceAccountId: string | null;
};

export type RecurrenceBillMatch = {
  name: string;
  expectedAmountMinor: number;
  currency: string;
  cadence: RecurrenceCadence;
  archived: boolean;
};

export type RecurrenceDismissal = {
  groupKey: string;
  amountMinor: number;
  currency: string;
  cadence: RecurrenceCadence;
  evidenceIds: string[];
};

const ELIGIBLE_KINDS = new Set(['expense', 'transfer', 'card_payment']);

function calendarDaysBetween(fromOn: string, toOn: string): number {
  const from = parsePlanningDate(fromOn);
  const to = parsePlanningDate(toOn);
  const fromUtc = Date.UTC(
    Number(from.slice(0, 4)),
    Number(from.slice(5, 7)) - 1,
    Number(from.slice(8, 10)),
  );
  const toUtc = Date.UTC(
    Number(to.slice(0, 4)),
    Number(to.slice(5, 7)) - 1,
    Number(to.slice(8, 10)),
  );
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

function matchingCadences(
  earlierOn: string,
  laterOn: string,
): RecurrenceCadence[] {
  if (laterOn <= earlierOn) {
    return [];
  }
  const matched: RecurrenceCadence[] = [];
  const intervalDays = calendarDaysBetween(earlierOn, laterOn);
  if (intervalDays >= 5 && intervalDays <= 9) {
    matched.push('weekly');
  }
  const monthlyOn = nextDueDate(earlierOn, 'monthly');
  if (Math.abs(calendarDaysBetween(monthlyOn, laterOn)) <= 3) {
    matched.push('monthly');
  }
  const yearlyOn = nextDueDate(earlierOn, 'yearly');
  if (Math.abs(calendarDaysBetween(yearlyOn, laterOn)) <= 7) {
    matched.push('yearly');
  }
  return matched;
}

function expenseGroupKey(row: RecurrenceHistoryRow): string | null {
  const identity = row.merchantId
    ? `merchant:${row.merchantId}`
    : normaliseMerchantText(row.payee)
      ? `payee:${normaliseMerchantText(row.payee)}`
      : null;
  if (!identity) {
    return null;
  }
  return `${identity}:${row.currency}:${row.amountMinor}`;
}

function transferGroupKey(row: RecurrenceHistoryRow): string | null {
  if (!row.sourceAccountId || !row.destinationAccountId) {
    return null;
  }
  const prefix = row.kind === 'card_payment' ? 'card_payment' : 'transfer';
  return `${prefix}:${row.sourceAccountId}:${row.destinationAccountId}:${row.currency}:${row.amountMinor}`;
}

function groupKeyFor(row: RecurrenceHistoryRow): string | null {
  if (row.kind === 'expense') {
    return expenseGroupKey(row);
  }
  if (row.kind === 'transfer' || row.kind === 'card_payment') {
    return transferGroupKey(row);
  }
  return null;
}

function candidateName(rows: RecurrenceHistoryRow[]): string {
  const last = rows[rows.length - 1];
  if (!last) {
    return '';
  }
  if (last.kind === 'expense') {
    if (last.merchantId && last.merchantName?.trim()) {
      return last.merchantName.trim();
    }
    return last.payee.trim();
  }
  const source = last.sourceAccountName?.trim() || last.sourceAccountId || '';
  const destination =
    last.destinationAccountName?.trim() || last.destinationAccountId || '';
  return `${source} to ${destination}`;
}

function sharedId(
  rows: RecurrenceHistoryRow[],
  read: (row: RecurrenceHistoryRow) => string | null,
): string | null {
  const first = read(rows[0] as RecurrenceHistoryRow);
  if (!first) {
    return null;
  }
  return rows.every((row) => read(row) === first) ? first : null;
}

function mostRecentRun(
  rows: RecurrenceHistoryRow[],
): { cadence: RecurrenceCadence; rows: RecurrenceHistoryRow[] } | null {
  if (rows.length < 3) {
    return null;
  }
  let cadence: RecurrenceCadence | null = null;
  let start = rows.length - 1;
  while (start > 0) {
    const earlier = rows[start - 1] as RecurrenceHistoryRow;
    const later = rows[start] as RecurrenceHistoryRow;
    const matched = matchingCadences(earlier.postedOn, later.postedOn);
    if (matched.length !== 1) {
      break;
    }
    const pairCadence = matched[0] as RecurrenceCadence;
    if (cadence && cadence !== pairCadence) {
      break;
    }
    cadence = pairCadence;
    start -= 1;
  }
  const run = rows.slice(start);
  if (!cadence || run.length < 3) {
    return null;
  }
  return { cadence, rows: run };
}

export function detectRecurringCandidates(
  rows: RecurrenceHistoryRow[],
): RecurrenceCandidate[] {
  const groups = new Map<string, RecurrenceHistoryRow[]>();
  for (const row of rows) {
    if (row.reversed || !ELIGIBLE_KINDS.has(row.kind)) {
      continue;
    }
    if (
      !Number.isInteger(row.amountMinor) ||
      row.amountMinor <= 0 ||
      !row.currency
    ) {
      continue;
    }
    try {
      parsePlanningDate(row.postedOn);
    } catch {
      continue;
    }
    const groupKey = groupKeyFor(row);
    if (!groupKey) {
      continue;
    }
    const group = groups.get(groupKey) ?? [];
    group.push(row);
    groups.set(groupKey, group);
  }

  const candidates: RecurrenceCandidate[] = [];
  for (const [groupKey, group] of groups) {
    const sorted = [...group].sort((left, right) => {
      if (left.postedOn === right.postedOn) {
        return left.id.localeCompare(right.id);
      }
      return left.postedOn.localeCompare(right.postedOn);
    });
    const run = mostRecentRun(sorted);
    if (!run) {
      continue;
    }
    const last = run.rows[run.rows.length - 1] as RecurrenceHistoryRow;
    const kind = last.kind;
    if (kind !== 'expense' && kind !== 'transfer' && kind !== 'card_payment') {
      continue;
    }
    const evidenceIds = run.rows.map((row) => row.id);
    candidates.push({
      id: `${groupKey}:${run.cadence}`,
      groupKey,
      name: candidateName(run.rows),
      kind,
      cadence: run.cadence,
      amountMinor: last.amountMinor,
      currency: last.currency,
      evidenceIds,
      nextDueOn: nextDueDate(last.postedOn, run.cadence),
      categoryId:
        kind === 'expense' ? sharedId(run.rows, (row) => row.categoryId) : null,
      sourceAccountId:
        kind === 'expense'
          ? sharedId(run.rows, (row) => row.sourceAccountId)
          : last.sourceAccountId,
    });
  }

  return candidates.sort((left, right) => left.id.localeCompare(right.id));
}

function sameEvidenceIds(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((id, index) => id === sortedRight[index]);
}

function matchesExistingBill(
  candidate: RecurrenceCandidate,
  bill: RecurrenceBillMatch,
): boolean {
  return (
    !bill.archived &&
    bill.cadence === candidate.cadence &&
    bill.expectedAmountMinor === candidate.amountMinor &&
    bill.currency === candidate.currency &&
    bill.name === candidate.name
  );
}

function matchesDismissal(
  candidate: RecurrenceCandidate,
  dismissal: RecurrenceDismissal,
): boolean {
  return (
    dismissal.groupKey === candidate.groupKey &&
    dismissal.amountMinor === candidate.amountMinor &&
    dismissal.currency === candidate.currency &&
    dismissal.cadence === candidate.cadence &&
    sameEvidenceIds(dismissal.evidenceIds, candidate.evidenceIds)
  );
}

export function visibleRecurringCandidates(input: {
  candidates: RecurrenceCandidate[];
  bills: RecurrenceBillMatch[];
  dismissals: RecurrenceDismissal[];
}): RecurrenceCandidate[] {
  return input.candidates.filter(
    (candidate) =>
      !input.bills.some((bill) => matchesExistingBill(candidate, bill)) &&
      !input.dismissals.some((dismissal) =>
        matchesDismissal(candidate, dismissal),
      ),
  );
}
