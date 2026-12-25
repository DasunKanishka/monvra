import { expect, test } from 'vitest';
import { matchMerchantAlias, normaliseMerchantText } from './merchant.js';

test('normalises merchant text by trim and case', () => {
  expect(normaliseMerchantText('  Market Stall  ')).toBe('market stall');
});

test('matches a payee or raw description after trim and case normalisation', () => {
  const aliases = [{ merchantId: 'm1', matchText: 'Market Stall' }];
  expect(matchMerchantAlias(aliases, ' market stall ', '')).toBe('m1');
  expect(matchMerchantAlias(aliases, '', 'MARKET STALL')).toBe('m1');
});

test('does not select a merchant for a non-matching string', () => {
  expect(
    matchMerchantAlias(
      [{ merchantId: 'm1', matchText: 'Market Stall' }],
      'Other Shop',
      'Other Shop',
    ),
  ).toBeNull();
});
