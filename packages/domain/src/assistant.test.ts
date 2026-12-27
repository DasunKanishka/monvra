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

test('removes only a trailing period suffix from a category name', () => {
  const category = (text: string) => {
    const query = parseAssistantQuery(text);
    return query?.kind === 'category_spend' ? query.categoryName : null;
  };
  expect(category('spend in Food   THIS PERIOD?')).toBe('Food');
  expect(category('spend in Rent & Utilities')).toBe('Rent & Utilities');
  expect(category('spend in this period')).toBe('this period');
  expect(category('spend in Food this period and more')).toBe(
    'Food this period and more',
  );
});

test('parses a query padded with whitespace without quadratic backtracking', () => {
  const started = performance.now();
  expect(parseAssistantQuery(`spend in a${' '.repeat(50_000)}!`)).toEqual({
    kind: 'category_spend',
    categoryName: 'a',
  });
  expect(performance.now() - started).toBeLessThan(1000);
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
