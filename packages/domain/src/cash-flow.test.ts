import { expect, test } from 'vitest';
import { projectCashFlow } from './cash-flow.js';

const posted = {
  cashAndBank: [
    { accountId: 'cash-1', kind: 'cash' as const, balanceMinor: 20000 },
    { accountId: 'bank-1', kind: 'bank' as const, balanceMinor: 80000 },
  ],
  cards: [{ accountId: 'card-1', balanceMinor: 15000 }],
};

test('starts from derived cash and bank balances and applies unpaid scheduled items', () => {
  const result = projectCashFlow({
    todayOn: '2026-12-24',
    months: 12,
    ...posted,
    unpaidItems: [
      { dueOn: '2026-12-28', amountMinor: 10000, kind: 'bill' },
      { dueOn: '2027-01-10', amountMinor: 5000, kind: 'loan' },
    ],
  });
  expect(result.startingSpendableMinor).toBe(100000);
  expect(result.months).toHaveLength(12);
  expect(result.months[0]?.projectedEndMinor).toBe(90000);
  expect(result.months[1]?.projectedEndMinor).toBe(85000);
  expect(result.postedCashAndBank).toEqual(posted.cashAndBank);
});

test('lists credit-card liability separately and does not treat it as spendable cash', () => {
  const result = projectCashFlow({
    todayOn: '2026-12-24',
    months: 12,
    ...posted,
    unpaidItems: [],
  });
  expect(result.startingSpendableMinor).toBe(100000);
  expect(result.cardLiabilityMinor).toBe(15000);
  expect(result.startingSpendableMinor).not.toBe(85000);
});

test('a what-if override changes the projection only and does not mutate posted balances', () => {
  const result = projectCashFlow({
    todayOn: '2026-12-24',
    months: 2,
    ...posted,
    unpaidItems: [{ dueOn: '2026-12-28', amountMinor: 10000, kind: 'bill' }],
    whatIfItems: [{ dueOn: '2026-12-28', amountMinor: 25000, kind: 'bill' }],
  });
  expect(result.months[0]?.projectedEndMinor).toBe(75000);
  expect(result.postedCashAndBank[1]?.balanceMinor).toBe(80000);
  expect(result.journal).toBeNull();
  expect(result.balanceDeltaMinor).toBe(0);
});

test('rejects a projection longer than 12 months', () => {
  expect(() =>
    projectCashFlow({
      todayOn: '2026-12-24',
      months: 13,
      ...posted,
      unpaidItems: [],
    }),
  ).toThrow(/12 months/i);
});
