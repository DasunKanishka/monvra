export type Insight = {
  kind:
    | 'uncategorised_spend'
    | 'negative_envelope'
    | 'watchlist_breach'
    | 'bill_due';
  summary: string;
  recordIds: string[];
};

export function deriveInsights(input: {
  uncategorisedSpentMinor: number;
  uncategorisedRecordIds?: string[];
  currency: string;
  negativeEnvelopes: Array<{ id: string; name: string }>;
  watchlistBreaches: Array<{ id: string; name: string }>;
  billsDue: Array<{ id: string; name: string; dueOn: string }>;
}): Insight[] {
  if (!Number.isInteger(input.uncategorisedSpentMinor)) {
    throw new Error('Amount must use integer minor units');
  }
  const insights: Insight[] = [];
  if (input.uncategorisedSpentMinor > 0) {
    insights.push({
      kind: 'uncategorised_spend',
      summary: `Uncategorised posted spend is ${input.uncategorisedSpentMinor} ${input.currency} minor units.`,
      recordIds: input.uncategorisedRecordIds ?? [],
    });
  }
  for (const envelope of input.negativeEnvelopes) {
    insights.push({
      kind: 'negative_envelope',
      summary: `${envelope.name} remaining is negative.`,
      recordIds: [envelope.id],
    });
  }
  for (const watchlist of input.watchlistBreaches) {
    insights.push({
      kind: 'watchlist_breach',
      summary: `${watchlist.name} is over its optional amount.`,
      recordIds: [watchlist.id],
    });
  }
  for (const bill of input.billsDue) {
    insights.push({
      kind: 'bill_due',
      summary: `${bill.name} is due on ${bill.dueOn}.`,
      recordIds: [bill.id],
    });
  }
  return insights;
}
