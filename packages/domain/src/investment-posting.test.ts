import { expect, test } from 'vitest';
import {
  buildInvestmentBuyJournal,
  buildInvestmentDividendJournal,
  buildInvestmentFeeJournal,
  buildInvestmentSellJournal,
} from './investment-posting.js';

function totals(
  lines: Array<{ direction: string; amount: { amountMinor: number } }>,
) {
  return lines.reduce(
    (sum, line) => {
      if (line.direction === 'debit') {
        sum.debit += line.amount.amountMinor;
      } else {
        sum.credit += line.amount.amountMinor;
      }
      return sum;
    },
    { debit: 0, credit: 0 },
  );
}

test('a buy debits the investment-asset account and credits the settlement account', () => {
  const journal = buildInvestmentBuyJournal({
    date: '2026-12-24',
    memo: 'Buy',
    settlementAccountId: 'cash',
    investmentAccountId: 'invest',
    amountMinor: 10_000,
    currency: 'LKR',
  });
  expect(journal.lines).toEqual([
    {
      accountId: 'invest',
      direction: 'debit',
      amount: { amountMinor: 10_000, currency: 'LKR' },
    },
    {
      accountId: 'cash',
      direction: 'credit',
      amount: { amountMinor: 10_000, currency: 'LKR' },
    },
  ]);
  expect(totals(journal.lines)).toEqual({ debit: 10_000, credit: 10_000 });
});

test('a sell posts proceeds, consumed cost, and realised gain or loss', () => {
  const gain = buildInvestmentSellJournal({
    date: '2026-12-24',
    memo: 'Sell',
    settlementAccountId: 'cash',
    investmentAccountId: 'invest',
    gainAccountId: 'gain',
    lossAccountId: 'loss',
    proceedsMinor: 18_000,
    consumedCostMinor: 16_000,
    currency: 'LKR',
  });
  expect(totals(gain.lines)).toEqual({ debit: 18_000, credit: 18_000 });
  expect(gain.lines.some((line) => line.accountId === 'gain')).toBe(true);

  const loss = buildInvestmentSellJournal({
    date: '2026-12-24',
    memo: 'Sell',
    settlementAccountId: 'cash',
    investmentAccountId: 'invest',
    gainAccountId: 'gain',
    lossAccountId: 'loss',
    proceedsMinor: 12_000,
    consumedCostMinor: 16_000,
    currency: 'LKR',
  });
  expect(totals(loss.lines)).toEqual({ debit: 16_000, credit: 16_000 });
  expect(loss.lines.some((line) => line.accountId === 'loss')).toBe(true);
});

test('a cash dividend and a cash fee post balanced income or expense journals', () => {
  const dividend = buildInvestmentDividendJournal({
    date: '2026-12-24',
    memo: 'Dividend',
    settlementAccountId: 'cash',
    incomeAccountId: 'div-income',
    amountMinor: 500,
    currency: 'LKR',
  });
  expect(totals(dividend.lines)).toEqual({ debit: 500, credit: 500 });

  const fee = buildInvestmentFeeJournal({
    date: '2026-12-24',
    memo: 'Fee',
    settlementAccountId: 'cash',
    expenseAccountId: 'fee-expense',
    amountMinor: 200,
    currency: 'LKR',
  });
  expect(totals(fee.lines)).toEqual({ debit: 200, credit: 200 });
});
