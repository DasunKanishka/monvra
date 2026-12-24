import { convertMoney } from './convert.js';
import { createMoney } from './money.js';
import { createRateRatio } from './rate.js';

export type HoldingFxRate = {
  baseCurrency: string;
  quoteCurrency: string;
  numerator: number;
  denominator: number;
};

export type ConvertedHoldingValue =
  | { status: 'converted'; amountMinor: number; currency: string }
  | { status: 'unconverted'; amountMinor: number; currency: string };

export function convertHoldingValue(input: {
  amountMinor: number;
  currency: string;
  investmentsCurrency: string;
  rate: HoldingFxRate | null;
}): ConvertedHoldingValue {
  if (!Number.isInteger(input.amountMinor)) {
    throw new Error('Amount must use integer minor units');
  }
  if (input.currency === input.investmentsCurrency) {
    return {
      status: 'converted',
      amountMinor: input.amountMinor,
      currency: input.investmentsCurrency,
    };
  }
  if (!input.rate) {
    return {
      status: 'unconverted',
      amountMinor: input.amountMinor,
      currency: input.currency,
    };
  }
  const converted = convertMoney(
    createMoney(input.amountMinor, input.currency),
    input.investmentsCurrency,
    createRateRatio(
      input.rate.baseCurrency,
      input.rate.quoteCurrency,
      input.rate.numerator,
      input.rate.denominator,
    ),
  );
  return {
    status: 'converted',
    amountMinor: converted.amountMinor,
    currency: converted.currency,
  };
}
