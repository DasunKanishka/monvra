import { expect, test } from 'vitest';
import {
  ruleMatches,
  suggestFromRules,
  type CategorisationRule,
  type RuleMatchInput,
} from './categorisation-rule.js';

function input(overrides: Partial<RuleMatchInput> = {}): RuleMatchInput {
  return {
    payee: 'Market Stall',
    rawDescription: 'POS MARKET STALL',
    amountMinor: 2500,
    accountId: 'cash-1',
    categoryId: null,
    reversed: false,
    kind: 'expense',
    ...overrides,
  };
}

const foodRule: CategorisationRule = {
  id: 'rule-1',
  priority: 10,
  enabled: true,
  conditions: [
    { kind: 'payee_contains', value: 'market' },
    { kind: 'amount_range', minMinor: 1000, maxMinor: 5000 },
    { kind: 'uncategorised' },
  ],
  actions: [
    { kind: 'set_merchant', merchantId: 'm1' },
    { kind: 'set_category', categoryId: 'food' },
  ],
};

test('matches an enabled rule with integer amount conditions', () => {
  expect(ruleMatches(foodRule, input())).toBe(true);
  expect(ruleMatches(foodRule, input({ amountMinor: 900 }))).toBe(false);
});

test('refuses a reversed row and a disabled rule', () => {
  expect(ruleMatches(foodRule, input({ reversed: true }))).toBe(false);
  expect(ruleMatches({ ...foodRule, enabled: false }, input())).toBe(false);
});

test('does not suggest an income or expense category for a transfer or card payment', () => {
  expect(
    suggestFromRules([foodRule], input({ kind: 'transfer', categoryId: null }))
      ?.categoryId,
  ).toBeNull();
  expect(
    suggestFromRules(
      [foodRule],
      input({ kind: 'card_payment', categoryId: null }),
    )?.categoryId,
  ).toBeNull();
});

test('returns the highest-priority matching suggestion', () => {
  const suggestion = suggestFromRules(
    [
      { ...foodRule, id: 'low', priority: 1 },
      {
        ...foodRule,
        id: 'high',
        priority: 20,
        actions: [{ kind: 'set_category', categoryId: 'groceries' }],
      },
    ],
    input(),
  );
  expect(suggestion?.ruleId).toBe('high');
  expect(suggestion?.categoryId).toBe('groceries');
});
