export type ReportKind =
  | 'income'
  | 'expense'
  | 'refund'
  | 'transfer'
  | 'card_payment'
  | 'opening_balance';

export type ReportInclusionInput = {
  kind: ReportKind;
  reversed: boolean;
  excludedFromReport: boolean;
};

export function includeInIncomeExpenseReport(
  input: ReportInclusionInput,
): boolean {
  if (input.reversed || input.excludedFromReport) {
    return false;
  }
  return (
    input.kind === 'income' ||
    input.kind === 'expense' ||
    input.kind === 'refund'
  );
}

export function expenseDeltaMinor(
  kind: 'expense' | 'refund',
  amountMinor: number,
): number {
  if (!Number.isInteger(amountMinor)) {
    throw new Error('Amount must use integer minor units');
  }
  return kind === 'refund' ? -amountMinor : amountMinor;
}
