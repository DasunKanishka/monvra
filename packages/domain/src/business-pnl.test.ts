import { expect, test } from 'vitest';
import { businessProfitAndLoss } from './business-pnl.js';

test('sums posted income and expense on linked accounts and omits personal accounts', () => {
  const result = businessProfitAndLoss({
    businessCurrency: 'LKR',
    linkedAccountIds: ['biz-cash'],
    fromOn: '2026-04-01',
    toOn: '2027-03-31',
    rows: [
      {
        accountId: 'biz-cash',
        kind: 'income',
        amountMinor: 20000,
        currency: 'LKR',
        postedOn: '2026-12-01',
        reversed: false,
      },
      {
        accountId: 'biz-cash',
        kind: 'expense',
        amountMinor: 5000,
        currency: 'LKR',
        postedOn: '2026-12-02',
        reversed: false,
      },
      {
        accountId: 'personal-cash',
        kind: 'income',
        amountMinor: 90000,
        currency: 'LKR',
        postedOn: '2026-12-03',
        reversed: false,
      },
    ],
  });

  expect(result.incomeMinor).toBe(20000);
  expect(result.expenseMinor).toBe(5000);
  expect(result.profitMinor).toBe(15000);
  expect(result.unconverted).toEqual([]);
});

test('treats transfers as transfers and ignores reversed rows', () => {
  const result = businessProfitAndLoss({
    businessCurrency: 'LKR',
    linkedAccountIds: ['biz-cash'],
    fromOn: '2026-04-01',
    toOn: '2027-03-31',
    rows: [
      {
        accountId: 'biz-cash',
        kind: 'transfer',
        amountMinor: 8000,
        currency: 'LKR',
        postedOn: '2026-12-01',
        reversed: false,
      },
      {
        accountId: 'biz-cash',
        kind: 'income',
        amountMinor: 3000,
        currency: 'LKR',
        postedOn: '2026-12-02',
        reversed: true,
      },
    ],
  });

  expect(result.incomeMinor).toBe(0);
  expect(result.expenseMinor).toBe(0);
  expect(result.profitMinor).toBe(0);
});

test('leaves a foreign amount unconverted when the journal snapshot is missing', () => {
  const result = businessProfitAndLoss({
    businessCurrency: 'LKR',
    linkedAccountIds: ['biz-usd'],
    fromOn: '2026-04-01',
    toOn: '2027-03-31',
    rows: [
      {
        accountId: 'biz-usd',
        kind: 'income',
        amountMinor: 1000,
        currency: 'USD',
        postedOn: '2026-12-01',
        reversed: false,
      },
    ],
  });

  expect(result.incomeMinor).toBe(0);
  expect(result.unconverted).toEqual([
    { amountMinor: 1000, currency: 'USD', kind: 'income' },
  ]);
});

test('converts a foreign posted amount only with the stored snapshot', () => {
  const result = businessProfitAndLoss({
    businessCurrency: 'LKR',
    linkedAccountIds: ['biz-usd'],
    fromOn: '2026-04-01',
    toOn: '2027-03-31',
    rows: [
      {
        accountId: 'biz-usd',
        kind: 'income',
        amountMinor: 1000,
        currency: 'USD',
        postedOn: '2026-12-01',
        reversed: false,
        convertedAmountMinor: 300000,
        convertedCurrency: 'LKR',
      },
    ],
  });

  expect(result.incomeMinor).toBe(300000);
  expect(result.unconverted).toEqual([]);
});
