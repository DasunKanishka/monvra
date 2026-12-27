import { convertMoney } from './convert.js';
import { createMoney } from './money.js';
import { createRateRatio } from './rate.js';

export type ReportFxSnapshot = {
  baseCurrency: string;
  quoteCurrency: string;
  numerator: number;
  denominator: number;
};

export type ConvertedReportAmount =
  | { status: 'converted'; amountMinor: number; currency: string }
  | { status: 'unconverted'; amountMinor: number; currency: string };

export function convertReportAmount(input: {
  amountMinor: number;
  currency: string;
  reportCurrency: string;
  snapshot: ReportFxSnapshot | null;
}): ConvertedReportAmount {
  if (!Number.isInteger(input.amountMinor)) {
    throw new Error('Amount must use integer minor units');
  }

  if (input.currency === input.reportCurrency) {
    return {
      status: 'converted',
      amountMinor: input.amountMinor,
      currency: input.reportCurrency,
    };
  }

  if (!input.snapshot) {
    return {
      status: 'unconverted',
      amountMinor: input.amountMinor,
      currency: input.currency,
    };
  }

  const converted = convertMoney(
    createMoney(input.amountMinor, input.currency),
    input.reportCurrency,
    createRateRatio(
      input.snapshot.baseCurrency,
      input.snapshot.quoteCurrency,
      input.snapshot.numerator,
      input.snapshot.denominator,
    ),
  );

  return {
    status: 'converted',
    amountMinor: converted.amountMinor,
    currency: converted.currency,
  };
}
