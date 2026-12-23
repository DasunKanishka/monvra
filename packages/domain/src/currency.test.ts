import { expect, test } from 'vitest';
import {
  CURRENCY_CATALOGUE_RETRIEVED,
  CURRENCY_CATALOGUE_SOURCE,
  getCurrency,
  listCurrencies,
} from './currency.js';

test('returns ISO metadata for LKR, USD, JPY, and a 3-decimal currency', () => {
  expect(getCurrency('LKR')).toEqual({
    code: 'LKR',
    name: 'Sri Lanka Rupee',
    minorUnit: 2,
  });
  expect(getCurrency('USD')).toEqual({
    code: 'USD',
    name: 'US Dollar',
    minorUnit: 2,
  });
  expect(getCurrency('JPY')).toEqual({
    code: 'JPY',
    name: 'Yen',
    minorUnit: 0,
  });
  expect(getCurrency('KWD')).toEqual({
    code: 'KWD',
    name: 'Kuwaiti Dinar',
    minorUnit: 3,
  });
});

test('rejects unknown or malformed currency codes', () => {
  expect(() => getCurrency('ZZZ')).toThrow('Unknown currency code');
  expect(() => getCurrency('lkr')).toThrow('Currency must be an ISO 4217 code');
  expect(() => getCurrency('US')).toThrow('Currency must be an ISO 4217 code');
  expect(() => getCurrency('XAU')).toThrow('Unknown currency code');
});

test('lists catalogue currencies including 0-decimal and 3-decimal exponents', () => {
  const codes = listCurrencies().map((currency) => currency.code);
  expect(codes).toContain('LKR');
  expect(codes).toContain('JPY');
  expect(codes).toContain('KWD');
  expect(listCurrencies().some((currency) => currency.minorUnit === 0)).toBe(
    true,
  );
  expect(listCurrencies().some((currency) => currency.minorUnit === 3)).toBe(
    true,
  );
});

test('records the official ISO 4217 exponent source and retrieval date', () => {
  expect(CURRENCY_CATALOGUE_SOURCE).toBe(
    'https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml',
  );
  expect(CURRENCY_CATALOGUE_RETRIEVED).toBe('2026-12-23');
});
