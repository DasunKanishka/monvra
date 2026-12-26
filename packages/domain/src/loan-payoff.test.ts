import { expect, test } from 'vitest';
import { generateLoanSchedule } from './loan-schedule.js';
import { planPayoff, type PayoffDebt } from './loan-payoff.js';

const loanA: PayoffDebt = {
  id: 'loan-a',
  name: 'Loan A',
  remainingPrincipalMinor: 100000,
  rateNumerator: 12,
  rateDenominator: 100,
  paymentMinor: 30000,
  nextDueOn: '2026-12-24',
  currency: 'LKR',
};

test('charges the same integer monthly interest as the existing loan schedule', () => {
  const schedule = generateLoanSchedule({
    remainingPrincipalMinor: loanA.remainingPrincipalMinor,
    rateNumerator: loanA.rateNumerator,
    rateDenominator: loanA.rateDenominator,
    paymentMinor: loanA.paymentMinor,
    nextDueOn: loanA.nextDueOn,
  });
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 0,
    todayOn: '2026-12-24',
    debts: [loanA],
  });
  expect(plan.payments[0]?.interestMinor).toBe(schedule[0]?.interestMinor);
  expect(plan.payments[0]?.interestMinor).toBe(1000);
  expect(plan.journal).toBeNull();
  expect(plan.remainingPrincipalDeltaMinor).toBe(0);
});

test('applies extra on the current target due date', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 5000,
    todayOn: '2026-01-01',
    debts: [
      {
        id: 'small',
        name: 'Small',
        remainingPrincipalMinor: 40000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
      {
        id: 'large',
        name: 'Large',
        remainingPrincipalMinor: 80000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-20',
        currency: 'LKR',
      },
    ],
  });
  const firstSmall = plan.payments.find((row) => row.debtId === 'small');
  const firstLarge = plan.payments.find((row) => row.debtId === 'large');
  expect(firstSmall?.dueOn).toBe('2026-01-10');
  expect(firstSmall?.extraMinor).toBe(5000);
  expect(firstSmall?.paymentMinor).toBe(15000);
  expect(firstLarge?.dueOn).toBe('2026-01-20');
  expect(firstLarge?.extraMinor).toBe(0);
  expect(firstLarge?.paymentMinor).toBe(10000);
});

test('keeps distinct calendar due dates distinct', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 0,
    todayOn: '2026-01-01',
    debts: [
      {
        id: 'early',
        name: 'Early',
        remainingPrincipalMinor: 20000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
      {
        id: 'late',
        name: 'Late',
        remainingPrincipalMinor: 20000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-20',
        currency: 'LKR',
      },
    ],
  });
  expect(
    plan.payments
      .filter((row) => row.debtId === 'early')
      .every((row) => row.dueOn.endsWith('-10')),
  ).toBe(true);
  expect(
    plan.payments
      .filter((row) => row.debtId === 'late')
      .every((row) => row.dueOn.endsWith('-20')),
  ).toBe(true);
});

test('treats an overdue next due date as today', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 0,
    todayOn: '2026-01-12',
    debts: [
      {
        id: 'overdue',
        name: 'Overdue',
        remainingPrincipalMinor: 20000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-05',
        currency: 'LKR',
      },
    ],
  });
  expect(plan.payments[0]?.dueOn).toBe('2026-01-12');
});

test('applies the monthly extra again on the next target due date', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 2000,
    todayOn: '2026-12-24',
    debts: [
      {
        id: 'repeat',
        name: 'Repeat',
        remainingPrincipalMinor: 30000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-12-24',
        currency: 'LKR',
      },
    ],
  });
  expect(plan.payments[0]?.paymentMinor).toBe(12000);
  expect(plan.payments[1]?.paymentMinor).toBe(12000);
  expect(plan.payments[2]?.paymentMinor).toBe(6000);
});

test('snowball sends extra to the smaller remaining principal first', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 4000,
    todayOn: '2026-01-01',
    debts: [
      {
        id: 'larger-low-rate',
        name: 'Larger',
        remainingPrincipalMinor: 80000,
        rateNumerator: 5,
        rateDenominator: 100,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
      {
        id: 'smaller-high-rate',
        name: 'Smaller',
        remainingPrincipalMinor: 40000,
        rateNumerator: 20,
        rateDenominator: 100,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
    ],
  });
  const firstSmaller = plan.payments.find(
    (row) => row.debtId === 'smaller-high-rate',
  );
  const firstLarger = plan.payments.find(
    (row) => row.debtId === 'larger-low-rate',
  );
  expect(firstSmaller?.extraMinor).toBe(4000);
  expect(firstLarger?.extraMinor).toBe(0);
});

test('avalanche sends extra to the higher interest rate first', () => {
  const plan = planPayoff({
    strategy: 'avalanche',
    extraMinor: 4000,
    todayOn: '2026-01-01',
    debts: [
      {
        id: 'larger-high-rate',
        name: 'Larger',
        remainingPrincipalMinor: 80000,
        rateNumerator: 20,
        rateDenominator: 100,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
      {
        id: 'smaller-low-rate',
        name: 'Smaller',
        remainingPrincipalMinor: 40000,
        rateNumerator: 5,
        rateDenominator: 100,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
    ],
  });
  const firstSmaller = plan.payments.find(
    (row) => row.debtId === 'smaller-low-rate',
  );
  const firstLarger = plan.payments.find(
    (row) => row.debtId === 'larger-high-rate',
  );
  expect(firstLarger?.extraMinor).toBe(4000);
  expect(firstSmaller?.extraMinor).toBe(0);
});

test('does not apply the monthly extra twice when two debts share a due date', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 5000,
    todayOn: '2026-01-01',
    debts: [
      {
        id: 'small',
        name: 'Small',
        remainingPrincipalMinor: 10000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
      {
        id: 'large',
        name: 'Large',
        remainingPrincipalMinor: 80000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
    ],
  });
  const firstSmall = plan.payments.find((row) => row.debtId === 'small');
  const firstLarge = plan.payments.find((row) => row.debtId === 'large');
  expect(firstSmall?.paymentMinor).toBe(10000);
  expect(firstSmall?.extraMinor).toBe(0);
  expect(firstLarge?.extraMinor).toBe(15000);
  expect(firstLarge?.paymentMinor).toBe(25000);
});

test('rolls a finished debt payment onto the next target', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 0,
    todayOn: '2026-01-01',
    debts: [
      {
        id: 'small',
        name: 'Small',
        remainingPrincipalMinor: 10000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 10000,
        nextDueOn: '2026-01-10',
        currency: 'LKR',
      },
      {
        id: 'large',
        name: 'Large',
        remainingPrincipalMinor: 50000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 5000,
        nextDueOn: '2026-01-20',
        currency: 'LKR',
      },
    ],
  });
  const firstLarge = plan.payments.find((row) => row.debtId === 'large');
  expect(firstLarge?.dueOn).toBe('2026-01-20');
  expect(firstLarge?.extraMinor).toBe(10000);
  expect(firstLarge?.paymentMinor).toBe(15000);
});

test('fails closed when outstanding debts mix currencies', () => {
  expect(() =>
    planPayoff({
      strategy: 'snowball',
      extraMinor: 0,
      todayOn: '2026-01-01',
      debts: [
        {
          id: 'lkr',
          name: 'LKR loan',
          remainingPrincipalMinor: 20000,
          rateNumerator: 0,
          rateDenominator: 1,
          paymentMinor: 10000,
          nextDueOn: '2026-01-10',
          currency: 'LKR',
        },
        {
          id: 'usd',
          name: 'USD loan',
          remainingPrincipalMinor: 20000,
          rateNumerator: 0,
          rateDenominator: 1,
          paymentMinor: 10000,
          nextDueOn: '2026-01-10',
          currency: 'USD',
        },
      ],
    }),
  ).toThrow(/one currency/i);
});

test('fails closed when card terms are missing or a payment does not cover interest', () => {
  expect(() =>
    planPayoff({
      strategy: 'avalanche',
      extraMinor: 0,
      todayOn: '2026-01-01',
      debts: [
        {
          id: 'card',
          name: 'Card',
          remainingPrincipalMinor: 20000,
          rateNumerator: 0,
          rateDenominator: 1,
          paymentMinor: 10000,
          nextDueOn: '2026-01-10',
          currency: 'LKR',
          termsMissing: true,
        },
      ],
    }),
  ).toThrow(/terms are missing/i);
  expect(() =>
    planPayoff({
      strategy: 'snowball',
      extraMinor: 0,
      todayOn: '2026-01-01',
      debts: [
        {
          id: 'underpaid',
          name: 'Underpaid',
          remainingPrincipalMinor: 100000,
          rateNumerator: 12,
          rateDenominator: 100,
          paymentMinor: 500,
          nextDueOn: '2026-01-10',
          currency: 'LKR',
        },
      ],
    }),
  ).toThrow(/interest/i);
});

test('puts leftover remainder on the final payment', () => {
  const plan = planPayoff({
    strategy: 'snowball',
    extraMinor: 0,
    todayOn: '2026-12-24',
    debts: [
      {
        id: 'remainder',
        name: 'Remainder',
        remainingPrincipalMinor: 50000,
        rateNumerator: 0,
        rateDenominator: 1,
        paymentMinor: 30000,
        nextDueOn: '2026-12-24',
        currency: 'LKR',
      },
    ],
  });
  expect(plan.payments).toHaveLength(2);
  expect(plan.payments[0]?.paymentMinor).toBe(30000);
  expect(plan.payments[1]?.paymentMinor).toBe(20000);
  expect(plan.payments[1]?.interestMinor).toBe(0);
  expect(plan.payoffOn).toBe('2027-01-24');
});
