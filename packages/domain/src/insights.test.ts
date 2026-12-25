import { expect, test } from 'vitest';
import { deriveInsights } from './insights.js';

test('names uncategorised spend, envelope breaches, watchlist breaches, and due bills', () => {
  const insights = deriveInsights({
    uncategorisedSpentMinor: 1500,
    currency: 'LKR',
    uncategorisedRecordIds: ['txn-1'],
    negativeEnvelopes: [{ id: 'env-1', name: 'Food' }],
    watchlistBreaches: [{ id: 'watch-1', name: 'Coffee' }],
    billsDue: [{ id: 'bill-1', name: 'Rent', dueOn: '2026-12-26' }],
  });
  expect(insights.map((insight) => insight.kind)).toEqual([
    'uncategorised_spend',
    'negative_envelope',
    'watchlist_breach',
    'bill_due',
  ]);
  expect(insights[0]?.recordIds).toEqual(['txn-1']);
  expect(insights[1]?.recordIds).toEqual(['env-1']);
});
