export type CurrencyCode = string & { readonly __brand: 'CurrencyCode' };

export type Money = {
  amountMinor: number;
  currency: CurrencyCode;
};

export function createMoney(amountMinor: number, currency: string): Money {
  if (!Number.isInteger(amountMinor)) {
    throw new Error('Money must use integer minor units');
  }

  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Error('Currency must be an ISO 4217 code');
  }

  return {
    amountMinor,
    currency: currency as CurrencyCode,
  };
}
