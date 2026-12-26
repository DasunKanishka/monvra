import { nextDueDate, parsePlanningDate } from './recurrence.js';

export type PayoffStrategy = 'snowball' | 'avalanche';

export type PayoffDebt = {
  id: string;
  name: string;
  remainingPrincipalMinor: number;
  rateNumerator: number;
  rateDenominator: number;
  paymentMinor: number;
  nextDueOn: string;
  currency: string;
  termsMissing?: boolean;
};

export type PayoffPayment = {
  debtId: string;
  dueOn: string;
  paymentMinor: number;
  extraMinor: number;
  principalMinor: number;
  interestMinor: number;
  remainingPrincipalMinor: number;
};

export type PayoffPlan = {
  strategy: PayoffStrategy;
  extraMinor: number;
  currency: string | null;
  totalInterestMinor: number;
  payoffOn: string;
  payments: PayoffPayment[];
  journal: null;
  remainingPrincipalDeltaMinor: 0;
};

const MAX_EVENTS = 600;

function assertIntegerMinor(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

function divideHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator === 0n) {
    throw new Error('Loan rate ratio must use integers');
  }
  const negative = numerator < 0n !== denominator < 0n;
  const absNumerator = numerator < 0n ? -numerator : numerator;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = absNumerator / absDenominator;
  const remainder = absNumerator % absDenominator;
  const rounded = remainder * 2n >= absDenominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

export function monthlyPayoffInterestMinor(
  remainingPrincipalMinor: number,
  rateNumerator: number,
  rateDenominator: number,
): number {
  return Number(
    divideHalfAwayFromZero(
      BigInt(remainingPrincipalMinor) * BigInt(rateNumerator),
      BigInt(rateDenominator) * 12n,
    ),
  );
}

function compareRate(left: PayoffDebt, right: PayoffDebt): number {
  const leftRate = BigInt(left.rateNumerator) * BigInt(right.rateDenominator);
  const rightRate = BigInt(right.rateNumerator) * BigInt(left.rateDenominator);
  if (leftRate === rightRate) {
    return 0;
  }
  return leftRate > rightRate ? 1 : -1;
}

function compareDebts(
  left: PayoffState,
  right: PayoffState,
  strategy: PayoffStrategy,
): number {
  if (strategy === 'snowball') {
    if (left.remainingPrincipalMinor !== right.remainingPrincipalMinor) {
      return left.remainingPrincipalMinor - right.remainingPrincipalMinor;
    }
    const rate = compareRate(right, left);
    if (rate !== 0) {
      return rate;
    }
  } else {
    const rate = compareRate(right, left);
    if (rate !== 0) {
      return rate;
    }
    if (left.remainingPrincipalMinor !== right.remainingPrincipalMinor) {
      return left.remainingPrincipalMinor - right.remainingPrincipalMinor;
    }
  }
  const name = left.name.localeCompare(right.name);
  if (name !== 0) {
    return name;
  }
  return left.id.localeCompare(right.id);
}

type PayoffState = PayoffDebt & {
  remainingPrincipalMinor: number;
  nextDueOn: string;
};

function activeDebts(debts: PayoffState[]): PayoffState[] {
  return debts.filter((debt) => debt.remainingPrincipalMinor > 0);
}

function chooseTarget(
  debts: PayoffState[],
  strategy: PayoffStrategy,
): PayoffState | undefined {
  return [...activeDebts(debts)].sort((left, right) =>
    compareDebts(left, right, strategy),
  )[0];
}

export function planPayoff(input: {
  strategy: PayoffStrategy;
  extraMinor: number;
  todayOn: string;
  debts: PayoffDebt[];
}): PayoffPlan {
  assertIntegerMinor(input.extraMinor);
  if (input.extraMinor < 0) {
    throw new Error('Amount must use integer minor units');
  }
  const todayOn = parsePlanningDate(input.todayOn);
  const currencies = new Set(input.debts.map((debt) => debt.currency));
  if (currencies.size > 1) {
    throw new Error('Payoff run requires one currency');
  }
  if (input.debts.some((debt) => debt.termsMissing)) {
    throw new Error('Card payoff terms are missing');
  }

  const debts: PayoffState[] = input.debts.map((debt) => {
    assertIntegerMinor(debt.remainingPrincipalMinor);
    assertIntegerMinor(debt.rateNumerator);
    assertIntegerMinor(debt.rateDenominator);
    assertIntegerMinor(debt.paymentMinor);
    if (debt.rateDenominator <= 0 || debt.rateNumerator < 0) {
      throw new Error('Loan rate ratio must use integers');
    }
    if (debt.remainingPrincipalMinor < 0 || debt.paymentMinor <= 0) {
      throw new Error('Loan amounts must use integer minor units');
    }
    const nextDueOn = parsePlanningDate(debt.nextDueOn);
    return {
      ...debt,
      nextDueOn: nextDueOn < todayOn ? todayOn : nextDueOn,
    };
  });

  const payments: PayoffPayment[] = [];
  let rolledPaymentMinor = 0;
  let leftoverExtraMinor = 0;
  let events = 0;

  while (activeDebts(debts).length > 0) {
    if (events >= MAX_EVENTS) {
      throw new Error('Payoff plan exceeds the maximum payment count');
    }
    events += 1;
    const dueOn = activeDebts(debts)
      .map((debt) => debt.nextDueOn)
      .sort()[0];
    if (!dueOn) {
      break;
    }
    const dueToday = activeDebts(debts)
      .filter((debt) => debt.nextDueOn === dueOn)
      .sort((left, right) => compareDebts(left, right, input.strategy));
    const dueIds = new Set(dueToday.map((debt) => debt.id));

    for (const debt of dueToday) {
      if (debt.remainingPrincipalMinor <= 0) {
        continue;
      }
      const interestMinor = monthlyPayoffInterestMinor(
        debt.remainingPrincipalMinor,
        debt.rateNumerator,
        debt.rateDenominator,
      );
      if (
        debt.paymentMinor <= interestMinor &&
        debt.remainingPrincipalMinor > 0
      ) {
        throw new Error('Loan payment must cover interest');
      }
      const payoffMinor = debt.remainingPrincipalMinor + interestMinor;
      const paymentMinor = Math.min(debt.paymentMinor, payoffMinor);
      const principalMinor = paymentMinor - interestMinor;
      debt.remainingPrincipalMinor -= principalMinor;
      payments.push({
        debtId: debt.id,
        dueOn,
        paymentMinor,
        extraMinor: 0,
        principalMinor,
        interestMinor,
        remainingPrincipalMinor: debt.remainingPrincipalMinor,
      });
      if (debt.remainingPrincipalMinor === 0) {
        rolledPaymentMinor += debt.paymentMinor;
      } else {
        debt.nextDueOn = nextDueDate(dueOn, 'monthly');
      }
    }

    let extraAvailableMinor = leftoverExtraMinor;
    leftoverExtraMinor = 0;
    let monthlyExtraAdded = false;
    while (true) {
      const target = chooseTarget(debts, input.strategy);
      if (!target) {
        extraAvailableMinor = 0;
        break;
      }
      if (!dueIds.has(target.id)) {
        leftoverExtraMinor = extraAvailableMinor;
        break;
      }
      if (!monthlyExtraAdded) {
        extraAvailableMinor += input.extraMinor + rolledPaymentMinor;
        monthlyExtraAdded = true;
      }
      if (extraAvailableMinor <= 0) {
        break;
      }
      const appliedExtraMinor = Math.min(
        extraAvailableMinor,
        target.remainingPrincipalMinor,
      );
      target.remainingPrincipalMinor -= appliedExtraMinor;
      extraAvailableMinor -= appliedExtraMinor;
      const existing = [...payments]
        .reverse()
        .find((row) => row.debtId === target.id && row.dueOn === dueOn);
      if (existing) {
        existing.extraMinor += appliedExtraMinor;
        existing.paymentMinor += appliedExtraMinor;
        existing.principalMinor += appliedExtraMinor;
        existing.remainingPrincipalMinor = target.remainingPrincipalMinor;
      } else {
        payments.push({
          debtId: target.id,
          dueOn,
          paymentMinor: appliedExtraMinor,
          extraMinor: appliedExtraMinor,
          principalMinor: appliedExtraMinor,
          interestMinor: 0,
          remainingPrincipalMinor: target.remainingPrincipalMinor,
        });
      }
      if (target.remainingPrincipalMinor === 0) {
        rolledPaymentMinor += target.paymentMinor;
        const nextTarget = chooseTarget(debts, input.strategy);
        if (nextTarget && dueIds.has(nextTarget.id)) {
          extraAvailableMinor += target.paymentMinor;
        }
        target.nextDueOn = dueOn;
      }
    }
  }

  return {
    strategy: input.strategy,
    extraMinor: input.extraMinor,
    currency: input.debts[0]?.currency ?? null,
    totalInterestMinor: payments.reduce(
      (sum, row) => sum + row.interestMinor,
      0,
    ),
    payoffOn: payments.at(-1)?.dueOn ?? todayOn,
    payments,
    journal: null,
    remainingPrincipalDeltaMinor: 0,
  };
}
