import { expect, test } from 'vitest';
import { answerAssistantQuery, parseAssistantQuery } from './assistant.js';

test('parses the bounded local assistant queries', () => {
  expect(parseAssistantQuery('What is my safe to spend?')).toEqual({
    kind: 'safe_to_spend',
  });
  expect(parseAssistantQuery('spend in Food this period')).toEqual({
    kind: 'category_spend',
    categoryName: 'Food',
  });
  expect(parseAssistantQuery('unpaid bills due')).toEqual({
    kind: 'unpaid_bills',
  });
  expect(parseAssistantQuery('cash and bank balances')).toEqual({
    kind: 'cash_balances',
  });
  expect(parseAssistantQuery('write a poem')).toBeNull();
});

test('labels calculated answers and refuses a missing figure', () => {
  expect(
    answerAssistantQuery(
      { kind: 'safe_to_spend' },
      {
        safeToSpendMinor: 12000,
        currency: 'LKR',
        categorySpendMinor: null,
        unpaidBillsMinor: 0,
        cashAndBankMinor: 50000,
      },
    ),
  ).toMatchObject({
    status: 'available',
    label: 'calculated',
    amountMinor: 12000,
  });
  expect(
    answerAssistantQuery(
      { kind: 'category_spend', categoryName: 'Food' },
      {
        safeToSpendMinor: 12000,
        currency: 'LKR',
        categorySpendMinor: null,
        unpaidBillsMinor: 0,
        cashAndBankMinor: 50000,
      },
    ).status,
  ).toBe('unavailable');
});
