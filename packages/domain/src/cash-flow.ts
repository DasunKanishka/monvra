import { parsePlanningDate } from './recurrence.js';

export type CashFlowAccountKind = 'cash' | 'bank';

export type CashFlowBalance = {
  accountId: string;
  kind: CashFlowAccountKind;
  balanceMinor: number;
};

export type CardLiability = {
  accountId: string;
  balanceMinor: number;
};

export type CashFlowItemKind = 'bill' | 'loan' | 'goal';

export type CashFlowItem = {
  dueOn: string;
  amountMinor: number;
  kind: CashFlowItemKind;
};

export type CashFlowMonth = {
  month: string;
  actualStartMinor: number;
  projectedEndMinor: number;
  itemsMinor: number;
};

export type CashFlowInput = {
  todayOn: string;
  months: number;
  cashAndBank: CashFlowBalance[];
  cards: CardLiability[];
  unpaidItems: CashFlowItem[];
  whatIfItems?: CashFlowItem[];
};

export type CashFlowResult = {
  startingSpendableMinor: number;
  cardLiabilityMinor: number;
  postedCashAndBank: CashFlowBalance[];
  months: CashFlowMonth[];
  journal: null;
  balanceDeltaMinor: 0;
};

function assertIntegerMinor(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

function monthKey(dateOn: string): string {
  return dateOn.slice(0, 7);
}

function addMonths(month: string, offset: number): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const total = year * 12 + (monthNumber - 1) + offset;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function projectCashFlow(input: CashFlowInput): CashFlowResult {
  if (
    !Number.isInteger(input.months) ||
    input.months < 1 ||
    input.months > 12
  ) {
    throw new Error('Cash-flow projection covers at most 12 months');
  }
  const todayOn = parsePlanningDate(input.todayOn);
  const postedCashAndBank = input.cashAndBank.map((account) => {
    assertIntegerMinor(account.balanceMinor);
    return { ...account };
  });
  const startingSpendableMinor = postedCashAndBank.reduce(
    (sum, account) => sum + account.balanceMinor,
    0,
  );
  const cardLiabilityMinor = input.cards.reduce((sum, card) => {
    assertIntegerMinor(card.balanceMinor);
    return sum + card.balanceMinor;
  }, 0);

  const items = (input.whatIfItems ?? input.unpaidItems).map((item) => {
    assertIntegerMinor(item.amountMinor);
    return { ...item, dueOn: parsePlanningDate(item.dueOn) };
  });

  const startMonth = monthKey(todayOn);
  const months: CashFlowMonth[] = [];
  let projected = startingSpendableMinor;

  for (let index = 0; index < input.months; index += 1) {
    const month = addMonths(startMonth, index);
    const itemsMinor = items
      .filter((item) => {
        if (index === 0) {
          return item.dueOn < todayOn || monthKey(item.dueOn) === month;
        }
        return monthKey(item.dueOn) === month;
      })
      .reduce((sum, item) => sum + item.amountMinor, 0);
    projected -= itemsMinor;
    months.push({
      month,
      actualStartMinor: startingSpendableMinor,
      projectedEndMinor: projected,
      itemsMinor,
    });
  }

  return {
    startingSpendableMinor,
    cardLiabilityMinor,
    postedCashAndBank,
    months,
    journal: null,
    balanceDeltaMinor: 0,
  };
}
