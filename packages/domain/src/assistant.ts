export type AssistantQuery =
  | { kind: 'safe_to_spend' }
  | { kind: 'category_spend'; categoryName: string }
  | { kind: 'unpaid_bills' }
  | { kind: 'cash_balances' };

export type AssistantFigures = {
  safeToSpendMinor: number | null;
  currency: string;
  categorySpendMinor: number | null;
  unpaidBillsMinor: number | null;
  cashAndBankMinor: number | null;
};

export type AssistantAnswer = {
  status: 'available' | 'unavailable';
  label: 'calculated';
  query: AssistantQuery['kind'];
  amountMinor: number | null;
  currency: string;
};

// A pattern such as /\s+this period$/ retries from every space in a long run
// of spaces, so the suffix is compared directly instead.
function withoutPeriodSuffix(category: string): string {
  const suffix = 'this period';
  if (!category.toLowerCase().endsWith(suffix)) return category;
  const name = category.slice(0, -suffix.length);
  return /\s$/.test(name) ? name : category;
}

export function parseAssistantQuery(text: string): AssistantQuery | null {
  const normalised = text.trim().toLowerCase();
  if (
    normalised.includes('safe to spend') ||
    normalised.includes('safe-to-spend')
  ) {
    return { kind: 'safe_to_spend' };
  }
  const categoryMatch = /spend in ([a-z0-9][a-z0-9 &/-]*)/i.exec(text.trim());
  if (categoryMatch?.[1]) {
    return {
      kind: 'category_spend',
      categoryName: withoutPeriodSuffix(categoryMatch[1]).trim(),
    };
  }
  if (normalised.includes('unpaid bills')) {
    return { kind: 'unpaid_bills' };
  }
  if (
    normalised.includes('cash and bank') ||
    normalised.includes('cash plus bank')
  ) {
    return { kind: 'cash_balances' };
  }
  return null;
}

export function answerAssistantQuery(
  query: AssistantQuery,
  figures: AssistantFigures,
): AssistantAnswer {
  const amountMinor =
    query.kind === 'safe_to_spend'
      ? figures.safeToSpendMinor
      : query.kind === 'category_spend'
        ? figures.categorySpendMinor
        : query.kind === 'unpaid_bills'
          ? figures.unpaidBillsMinor
          : figures.cashAndBankMinor;
  if (amountMinor === null || !Number.isInteger(amountMinor)) {
    return {
      status: 'unavailable',
      label: 'calculated',
      query: query.kind,
      amountMinor: null,
      currency: figures.currency,
    };
  }
  return {
    status: 'available',
    label: 'calculated',
    query: query.kind,
    amountMinor,
    currency: figures.currency,
  };
}
