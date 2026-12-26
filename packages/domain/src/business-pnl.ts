export type BusinessPostedKind = 'income' | 'expense' | 'transfer';

export type BusinessPostedRow = {
  accountId: string;
  kind: BusinessPostedKind;
  amountMinor: number;
  currency: string;
  postedOn: string;
  reversed: boolean;
  convertedAmountMinor?: number;
  convertedCurrency?: string;
};

export type UnconvertedBusinessAmount = {
  amountMinor: number;
  currency: string;
  kind: 'income' | 'expense';
};

export type BusinessProfitAndLoss = {
  incomeMinor: number;
  expenseMinor: number;
  profitMinor: number;
  unconverted: UnconvertedBusinessAmount[];
};

export function businessProfitAndLoss(input: {
  businessCurrency: string;
  linkedAccountIds: string[];
  fromOn: string;
  toOn: string;
  rows: BusinessPostedRow[];
}): BusinessProfitAndLoss {
  const linked = new Set(input.linkedAccountIds);
  let incomeMinor = 0;
  let expenseMinor = 0;
  const unconverted: UnconvertedBusinessAmount[] = [];

  for (const row of input.rows) {
    if (
      row.reversed ||
      !linked.has(row.accountId) ||
      row.kind === 'transfer' ||
      row.postedOn < input.fromOn ||
      row.postedOn > input.toOn
    ) {
      continue;
    }
    const converted = convertPostedAmount(row, input.businessCurrency);
    if (converted === null) {
      unconverted.push({
        amountMinor: row.amountMinor,
        currency: row.currency,
        kind: row.kind,
      });
      continue;
    }
    if (row.kind === 'income') {
      incomeMinor += converted;
    } else {
      expenseMinor += converted;
    }
  }

  return {
    incomeMinor,
    expenseMinor,
    profitMinor: incomeMinor - expenseMinor,
    unconverted,
  };
}

function convertPostedAmount(
  row: BusinessPostedRow,
  businessCurrency: string,
): number | null {
  if (row.currency === businessCurrency) {
    return row.amountMinor;
  }
  if (
    row.convertedAmountMinor !== undefined &&
    row.convertedCurrency === businessCurrency &&
    Number.isInteger(row.convertedAmountMinor)
  ) {
    return row.convertedAmountMinor;
  }
  return null;
}
