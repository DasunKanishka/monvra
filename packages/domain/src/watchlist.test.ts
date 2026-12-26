import { expect, test } from 'vitest';
import {
  matchesWatchlist,
  watchlistBreached,
  watchlistPeriodTotal,
  type WatchlistActivityLine,
} from './watchlist.js';

const period = { startOn: '2026-12-01', endOn: '2026-12-31' };

function line(
  overrides: Partial<WatchlistActivityLine> = {},
): WatchlistActivityLine {
  return {
    kind: 'expense',
    postedOn: '2026-12-10',
    amountMinor: 2500,
    categoryId: 'food',
    splits: [],
    reversed: false,
    excludedFromBudget: false,
    tagIds: ['market'],
    payee: 'Market Stall',
    ...overrides,
  };
}

test('a watchlist matches posted rows by tag, category, or raw payee', () => {
  expect(matchesWatchlist(line(), { tagId: 'market' })).toBe(true);
  expect(matchesWatchlist(line(), { categoryId: 'food' })).toBe(true);
  expect(matchesWatchlist(line(), { payee: 'market stall' })).toBe(true);
  expect(
    matchesWatchlist(line({ payee: 'POS 123', merchantName: 'Market Stall' }), {
      payee: 'market stall',
    }),
  ).toBe(true);
  expect(matchesWatchlist(line(), { tagId: 'fuel' })).toBe(false);
  expect(
    matchesWatchlist(line({ reversed: true }), { categoryId: 'food' }),
  ).toBe(false);
});

test('a period total uses integer minor units', () => {
  const lines = [
    line({ amountMinor: 2500 }),
    line({ kind: 'refund', amountMinor: 500 }),
    line({ amountMinor: 1000, postedOn: '2026-11-01' }),
  ];
  expect(watchlistPeriodTotal(lines, { categoryId: 'food' }, period)).toBe(
    2000,
  );
});

test('an optional amount breach is reported', () => {
  expect(watchlistBreached(3000, 2500)).toBe(true);
  expect(watchlistBreached(2000, 2500)).toBe(false);
  expect(watchlistBreached(3000, null)).toBe(false);
});
