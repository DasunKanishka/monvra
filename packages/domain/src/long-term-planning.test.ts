import { expect, test } from 'vitest';
import {
  applyAssumptionOverrides,
  assembleStartingPot,
  averagePostedCashFlow,
  fillHistoricalAssumptions,
  percentilePaths,
  scoreGoalSuccess,
  scoreRetirementSuccess,
  suggestTenthPercentileGap,
} from './long-term-planning.js';

test('adds cash, bank, and valued holdings without double-counting settlement cash', () => {
  const pot = assembleStartingPot({
    runCurrency: 'LKR',
    cashAndBank: [
      {
        id: 'cash-1',
        amountMinor: 50_000,
        currency: 'LKR',
        convertedMinor: 50_000,
      },
      {
        id: 'settle-1',
        amountMinor: 10_000,
        currency: 'LKR',
        convertedMinor: 10_000,
      },
    ],
    holdings: [
      {
        id: 'hold-1',
        name: 'Fund',
        valued: true,
        marketValueMinor: 20_000,
        currency: 'LKR',
        convertedMinor: 20_000,
        settlementAccountId: 'settle-1',
      },
    ],
  });

  expect(pot.startPotMinor).toBe(80_000);
  expect(pot.unvaluedHoldings).toEqual([]);
  expect(pot.journal).toBeNull();
});

test('lists unvalued holdings and omits them from the pot', () => {
  const pot = assembleStartingPot({
    runCurrency: 'LKR',
    cashAndBank: [
      {
        id: 'cash-1',
        amountMinor: 50_000,
        currency: 'LKR',
        convertedMinor: 50_000,
      },
    ],
    holdings: [
      {
        id: 'hold-2',
        name: 'Unpriced',
        valued: false,
        marketValueMinor: null,
        currency: 'LKR',
        convertedMinor: null,
        settlementAccountId: 'cash-1',
      },
    ],
  });

  expect(pot.startPotMinor).toBe(50_000);
  expect(pot.unvaluedHoldings).toEqual([{ id: 'hold-2', name: 'Unpriced' }]);
});

test('fails closed when a foreign amount has no stored conversion', () => {
  expect(() =>
    assembleStartingPot({
      runCurrency: 'LKR',
      cashAndBank: [
        {
          id: 'usd-1',
          amountMinor: 1_000,
          currency: 'USD',
          convertedMinor: null,
        },
      ],
      holdings: [],
    }),
  ).toThrow(/missing FX/i);
});

test('averages the last 12 complete months and ignores the current month', () => {
  const average = averagePostedCashFlow({
    todayOn: '2026-12-26',
    overrideIncomeMinor: null,
    overrideSpendingMinor: null,
    rows: [
      row('2025-11-15', 'income', 120_000),
      row('2025-12-15', 'income', 120_000),
      row('2026-01-15', 'income', 120_000),
      row('2026-02-15', 'income', 120_000),
      row('2026-03-15', 'income', 120_000),
      row('2026-04-15', 'income', 120_000),
      row('2026-05-15', 'income', 120_000),
      row('2026-06-15', 'income', 120_000),
      row('2026-07-15', 'income', 120_000),
      row('2026-08-15', 'income', 120_000),
      row('2026-09-15', 'income', 120_000),
      row('2026-10-15', 'income', 120_000),
      row('2026-11-15', 'income', 120_000),
      row('2026-11-16', 'expense', 60_000),
      row('2026-12-02', 'income', 999_000),
      row('2026-12-03', 'expense', 999_000),
    ],
  });

  expect(average.monthlyIncomeMinor).toBe(120_000);
  expect(average.monthlySpendingMinor).toBe(5_000);
  expect(average.completeMonthCount).toBe(12);
});

test('omits transfers, card payments, reversed rows, and excluded rows', () => {
  const average = averagePostedCashFlow({
    todayOn: '2026-12-26',
    overrideIncomeMinor: null,
    overrideSpendingMinor: null,
    rows: [
      ...completeHistory(),
      row('2026-11-20', 'transfer', 50_000),
      row('2026-11-21', 'card_payment', 40_000),
      { ...row('2026-11-22', 'expense', 30_000), reversed: true },
      { ...row('2026-11-23', 'expense', 20_000), excludedFromReport: true },
    ],
  });

  expect(average.monthlySpendingMinor).toBe(5_000);
});

test('fails closed when fewer than 3 complete months exist and overrides are missing', () => {
  expect(() =>
    averagePostedCashFlow({
      todayOn: '2026-12-26',
      overrideIncomeMinor: null,
      overrideSpendingMinor: null,
      rows: [
        row('2026-10-15', 'income', 100_000),
        row('2026-11-15', 'expense', 40_000),
      ],
    }),
  ).toThrow(/complete months/i);
});

test('uses overrides when posted history is thin', () => {
  const average = averagePostedCashFlow({
    todayOn: '2026-12-26',
    overrideIncomeMinor: 90_000,
    overrideSpendingMinor: 40_000,
    rows: [row('2026-11-15', 'income', 100_000)],
  });

  expect(average.monthlyIncomeMinor).toBe(90_000);
  expect(average.monthlySpendingMinor).toBe(40_000);
});

function row(
  postedOn: string,
  kind: 'income' | 'expense' | 'transfer' | 'card_payment',
  amountMinor: number,
) {
  return {
    postedOn,
    kind,
    amountMinor,
    reversed: false,
    excludedFromReport: false,
  };
}

const pathInput = {
  seed: 42,
  pathCount: 1000 as const,
  todayOn: '2026-12-26',
  endOn: '2027-12-26',
  startPotMinor: 100_000,
  monthlyIncomeMinor: 20_000,
  monthlySpendingMinor: 10_000,
  returnBps: 0,
  volatilityBps: 0,
  inflationBps: 0,
  debts: [] as Array<{
    paymentMinor: number;
    nextDueOn: string;
    termsMissing?: boolean;
  }>,
};

test('reproduces the same percentiles from the same seed and inputs', () => {
  const first = percentilePaths(pathInput);
  const second = percentilePaths(pathInput);
  expect(first.p10Minor).toEqual(second.p10Minor);
  expect(first.p50Minor).toEqual(second.p50Minor);
  expect(first.p90Minor).toEqual(second.p90Minor);
  expect(first.p50Minor).toHaveLength(12);
});

test('inflates income and spending yearly and leaves debt payments unchanged', () => {
  const result = percentilePaths({
    ...pathInput,
    endOn: '2028-12-26',
    startPotMinor: 0,
    monthlyIncomeMinor: 1_000,
    monthlySpendingMinor: 0,
    inflationBps: 10_000,
    debts: [{ paymentMinor: 100, nextDueOn: '2026-12-26' }],
  });
  const yearOne = result.p50Minor[11]!;
  const yearTwo = result.p50Minor[23]!;
  expect(yearOne).toBe((1_000 - 100) * 12);
  expect(yearTwo).toBe(yearOne + 2_000 * 12 - 100 * 12);
});

test('subtracts scheduled debt payments without changing the starting pot', () => {
  const result = percentilePaths({
    ...pathInput,
    monthlyIncomeMinor: 0,
    monthlySpendingMinor: 0,
    debts: [{ paymentMinor: 10_000, nextDueOn: '2026-12-26' }],
  });
  expect(result.startPotMinor).toBe(100_000);
  expect(result.p50Minor[0]).toBe(90_000);
});

test('fails closed when a card is missing payoff terms', () => {
  expect(() =>
    percentilePaths({
      ...pathInput,
      debts: [
        { paymentMinor: 5_000, nextDueOn: '2026-12-26', termsMissing: true },
      ],
    }),
  ).toThrow(/card terms/i);
});

test('fails closed when the end date is more than 50 years away', () => {
  expect(() =>
    percentilePaths({
      ...pathInput,
      endOn: '2076-12-27',
    }),
  ).toThrow(/50 years/i);
});

test('leaves historical fill unavailable without enough stored history', () => {
  expect(
    fillHistoricalAssumptions([
      { on: '2026-11-01', valueMinor: 100_000 },
      { on: '2026-12-01', valueMinor: 101_000 },
    ]),
  ).toEqual({ status: 'unavailable' });
});

test('fills return and volatility from stored history and allows overwrite', () => {
  const filled = fillHistoricalAssumptions([
    { on: '2026-09-01', valueMinor: 100_000 },
    { on: '2026-10-01', valueMinor: 101_000 },
    { on: '2026-11-01', valueMinor: 99_000 },
    { on: '2026-12-01', valueMinor: 102_000 },
  ]);
  expect(filled.status).toBe('available');
  if (filled.status === 'available') {
    expect(Number.isInteger(filled.returnBps)).toBe(true);
    expect(Number.isInteger(filled.volatilityBps)).toBe(true);
    expect(filled.label).toBe('past-performance');
  }
  expect(
    applyAssumptionOverrides(filled, {
      returnBps: 400,
      volatilityBps: 1_200,
    }),
  ).toMatchObject({ returnBps: 400, volatilityBps: 1_200 });
});

test('scores a goal when the target-date pot meets the inflated target', () => {
  expect(
    scoreGoalSuccess({
      potMinor: 120_000,
      targetMinor: 100_000,
      inflationBps: 0,
      years: 0,
    }),
  ).toBe(true);
  expect(
    scoreGoalSuccess({
      potMinor: 90_000,
      targetMinor: 100_000,
      inflationBps: 0,
      years: 0,
    }),
  ).toBe(false);
});

test('scores retirement only when the pot stays non-negative and defaults income to zero', () => {
  expect(
    scoreRetirementSuccess({
      potsMinor: [10_000, 1_000, 0],
      retirementIncomeMinor: null,
    }),
  ).toMatchObject({ success: true, retirementIncomeMinor: 0 });
  expect(
    scoreRetirementSuccess({
      potsMinor: [10_000, -1],
      retirementIncomeMinor: null,
    }).success,
  ).toBe(false);
});

test('uses retirement income and spending on and after the retirement date', () => {
  const result = percentilePaths({
    ...pathInput,
    endOn: '2027-03-26',
    startPotMinor: 0,
    monthlyIncomeMinor: 10_000,
    monthlySpendingMinor: 1_000,
    kind: 'retirement',
    retirementOn: '2027-02-01',
    retirementIncomeMinor: 2_000,
    retirementSpendingMinor: 4_000,
  });
  expect(result.p50Minor).toHaveLength(3);
  expect(result.p50Minor[0]).toBe(9_000);
  expect(result.p50Minor[1]).toBe(18_000);
  expect(result.p50Minor[2]).toBe(16_000);
});

test('stops loan payments after remaining principal is paid', () => {
  const result = percentilePaths({
    ...pathInput,
    monthlyIncomeMinor: 0,
    monthlySpendingMinor: 0,
    debts: [
      {
        paymentMinor: 10_000,
        nextDueOn: '2026-12-26',
        remainingMinor: 15_000,
      },
    ],
  });
  expect(result.p50Minor[0]).toBe(90_000);
  expect(result.p50Minor[1]).toBe(85_000);
  expect(result.p50Minor[2]).toBe(85_000);
});

test('inflates the goal target over the simulated months', () => {
  const suggestion = suggestTenthPercentileGap({
    ...pathInput,
    startPotMinor: 0,
    monthlyIncomeMinor: 10_000,
    monthlySpendingMinor: 0,
    inflationBps: 10_000,
    kind: 'goal',
    targetMinor: 70_000,
  });
  expect(suggestion.journal).toBeNull();
  expect(suggestion.extraMonthlyContributionMinor).toBeGreaterThan(0);
});

test('suggests the 10th-percentile gap without writing a journal', () => {
  const suggestion = suggestTenthPercentileGap({
    ...pathInput,
    startPotMinor: 0,
    monthlyIncomeMinor: 1_000,
    monthlySpendingMinor: 5_000,
    kind: 'goal',
    targetMinor: 50_000,
  });
  expect(suggestion.journal).toBeNull();
  expect(suggestion.extraMonthlyContributionMinor).toBeGreaterThan(0);
  expect(suggestion.incomeIncreaseMinor).toBe(
    suggestion.extraMonthlyContributionMinor,
  );
});

function completeHistory() {
  return [
    row('2025-12-15', 'income', 120_000),
    row('2026-01-15', 'income', 120_000),
    row('2026-02-15', 'income', 120_000),
    row('2026-03-15', 'income', 120_000),
    row('2026-04-15', 'income', 120_000),
    row('2026-05-15', 'income', 120_000),
    row('2026-06-15', 'income', 120_000),
    row('2026-07-15', 'income', 120_000),
    row('2026-08-15', 'income', 120_000),
    row('2026-09-15', 'income', 120_000),
    row('2026-10-15', 'income', 120_000),
    row('2026-11-15', 'income', 120_000),
    row('2026-11-16', 'expense', 60_000),
  ];
}
