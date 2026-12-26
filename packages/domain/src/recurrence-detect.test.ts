import { expect, test } from 'vitest';
import {
  detectRecurringCandidates,
  visibleRecurringCandidates,
  type RecurrenceDismissal,
  type RecurrenceHistoryRow,
} from './recurrence-detect.js';

function expense(
  overrides: Partial<RecurrenceHistoryRow> &
    Pick<RecurrenceHistoryRow, 'id' | 'postedOn'>,
): RecurrenceHistoryRow {
  return {
    amountMinor: 250000,
    currency: 'LKR',
    kind: 'expense',
    merchantId: null,
    merchantName: null,
    payee: 'Dialog',
    categoryId: 'cat-phone',
    sourceAccountId: 'acct-bank',
    destinationAccountId: null,
    sourceAccountName: 'Everyday',
    destinationAccountName: null,
    reversed: false,
    ...overrides,
  };
}

test('groups expenses by linked merchant before payee', () => {
  const candidates = detectRecurringCandidates([
    expense({
      id: 't1',
      postedOn: '2026-01-05',
      merchantId: 'm-dialog',
      merchantName: 'Dialog',
      payee: 'DIALOG AXIATA',
    }),
    expense({
      id: 't2',
      postedOn: '2026-02-05',
      merchantId: 'm-dialog',
      merchantName: 'Dialog',
      payee: 'Dialog Reload',
    }),
    expense({
      id: 't3',
      postedOn: '2026-03-05',
      merchantId: 'm-dialog',
      merchantName: 'Dialog',
      payee: 'dialog.lk',
    }),
  ]);

  expect(candidates).toHaveLength(1);
  expect(candidates[0]?.name).toBe('Dialog');
  expect(candidates[0]?.groupKey).toBe('merchant:m-dialog:LKR:250000');
  expect(candidates[0]?.evidenceIds).toEqual(['t1', 't2', 't3']);
});

test('groups expenses by normalised payee when no merchant is linked', () => {
  const candidates = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-05', payee: ' Dialog ' }),
    expense({ id: 't2', postedOn: '2026-02-05', payee: 'DIALOG' }),
    expense({ id: 't3', postedOn: '2026-03-05', payee: 'dialog' }),
  ]);

  expect(candidates).toHaveLength(1);
  expect(candidates[0]?.groupKey).toBe('payee:dialog:LKR:250000');
  expect(candidates[0]?.cadence).toBe('monthly');
  expect(candidates[0]?.amountMinor).toBe(250000);
  expect(candidates[0]?.currency).toBe('LKR');
});

test('skips an expense with no merchant and an empty payee', () => {
  const candidates = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-05', payee: '  ' }),
    expense({ id: 't2', postedOn: '2026-02-05', payee: '' }),
    expense({ id: 't3', postedOn: '2026-03-05', payee: '' }),
  ]);

  expect(candidates).toEqual([]);
});

test('groups transfers by source account, destination account, currency, and amount', () => {
  const transfer = (id: string, postedOn: string): RecurrenceHistoryRow => ({
    id,
    postedOn,
    amountMinor: 1000000,
    currency: 'LKR',
    kind: 'transfer',
    merchantId: null,
    merchantName: null,
    payee: '',
    categoryId: null,
    sourceAccountId: 'acct-bank',
    destinationAccountId: 'acct-save',
    sourceAccountName: 'Everyday',
    destinationAccountName: 'Savings',
    reversed: false,
  });

  const candidates = detectRecurringCandidates([
    transfer('t1', '2026-01-01'),
    transfer('t2', '2026-02-01'),
    transfer('t3', '2026-03-01'),
  ]);

  expect(candidates).toHaveLength(1);
  expect(candidates[0]?.kind).toBe('transfer');
  expect(candidates[0]?.groupKey).toBe(
    'transfer:acct-bank:acct-save:LKR:1000000',
  );
  expect(candidates[0]?.name).toBe('Everyday to Savings');
});

test('requires three exact monthly posts and rejects two posts', () => {
  const three = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-10' }),
    expense({ id: 't2', postedOn: '2026-02-10' }),
    expense({ id: 't3', postedOn: '2026-03-10' }),
  ]);
  const two = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-10' }),
    expense({ id: 't2', postedOn: '2026-02-10' }),
  ]);

  expect(three).toHaveLength(1);
  expect(three[0]?.cadence).toBe('monthly');
  expect(three[0]?.nextDueOn).toBe('2026-04-10');
  expect(two).toEqual([]);
});

test('rejects a varying amount, a missed month, income, and a reversed row', () => {
  expect(
    detectRecurringCandidates([
      expense({ id: 't1', postedOn: '2026-01-10', amountMinor: 250000 }),
      expense({ id: 't2', postedOn: '2026-02-10', amountMinor: 260000 }),
      expense({ id: 't3', postedOn: '2026-03-10', amountMinor: 250000 }),
    ]),
  ).toEqual([]);

  expect(
    detectRecurringCandidates([
      expense({ id: 't1', postedOn: '2026-01-10' }),
      expense({ id: 't2', postedOn: '2026-02-10' }),
      expense({ id: 't3', postedOn: '2026-04-10' }),
    ]),
  ).toEqual([]);

  expect(
    detectRecurringCandidates([
      expense({ id: 't1', postedOn: '2026-01-10', kind: 'income' }),
      expense({ id: 't2', postedOn: '2026-02-10', kind: 'income' }),
      expense({ id: 't3', postedOn: '2026-03-10', kind: 'income' }),
    ]),
  ).toEqual([]);

  expect(
    detectRecurringCandidates([
      expense({ id: 't1', postedOn: '2026-01-10' }),
      expense({ id: 't2', postedOn: '2026-02-10', reversed: true }),
      expense({ id: 't3', postedOn: '2026-03-10' }),
      expense({ id: 't4', postedOn: '2026-04-10' }),
    ]),
  ).toEqual([]);
});

test('detects weekly cadence inside the 5 to 9 day window', () => {
  const candidates = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-01' }),
    expense({ id: 't2', postedOn: '2026-01-08' }),
    expense({ id: 't3', postedOn: '2026-01-15' }),
  ]);

  expect(candidates).toHaveLength(1);
  expect(candidates[0]?.cadence).toBe('weekly');
});

test('fails closed when a consecutive pair fits no cadence', () => {
  expect(
    detectRecurringCandidates([
      expense({ id: 't1', postedOn: '2026-01-01' }),
      expense({ id: 't2', postedOn: '2026-01-11' }),
      expense({ id: 't3', postedOn: '2026-01-21' }),
    ]),
  ).toEqual([]);
});

test('detects yearly cadence and card-payment transfers', () => {
  const yearly = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2024-03-15' }),
    expense({ id: 't2', postedOn: '2025-03-15' }),
    expense({ id: 't3', postedOn: '2026-03-15' }),
  ]);
  expect(yearly).toHaveLength(1);
  expect(yearly[0]?.cadence).toBe('yearly');

  const card = (id: string, postedOn: string): RecurrenceHistoryRow => ({
    id,
    postedOn,
    amountMinor: 500000,
    currency: 'LKR',
    kind: 'card_payment',
    merchantId: null,
    merchantName: null,
    payee: '',
    categoryId: null,
    sourceAccountId: 'acct-bank',
    destinationAccountId: 'acct-card',
    sourceAccountName: 'Everyday',
    destinationAccountName: 'Visa',
    reversed: false,
  });
  const cards = detectRecurringCandidates([
    card('c1', '2026-01-20'),
    card('c2', '2026-02-20'),
    card('c3', '2026-03-20'),
  ]);
  expect(cards).toHaveLength(1);
  expect(cards[0]?.kind).toBe('card_payment');
  expect(cards[0]?.groupKey).toBe(
    'card_payment:acct-bank:acct-card:LKR:500000',
  );
});

test('fills category and source account only when every matching expense shares them', () => {
  const shared = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-10' }),
    expense({ id: 't2', postedOn: '2026-02-10' }),
    expense({ id: 't3', postedOn: '2026-03-10' }),
  ]);
  const mixed = detectRecurringCandidates([
    expense({ id: 't1', postedOn: '2026-01-10', categoryId: 'cat-phone' }),
    expense({ id: 't2', postedOn: '2026-02-10', categoryId: 'cat-other' }),
    expense({ id: 't3', postedOn: '2026-03-10', categoryId: 'cat-phone' }),
  ]);

  expect(shared[0]?.categoryId).toBe('cat-phone');
  expect(shared[0]?.sourceAccountId).toBe('acct-bank');
  expect(mixed[0]?.categoryId).toBeNull();
});

const monthlyHistory = [
  expense({ id: 't1', postedOn: '2026-01-10' }),
  expense({ id: 't2', postedOn: '2026-02-10' }),
  expense({ id: 't3', postedOn: '2026-03-10' }),
];

test('omits a candidate that already matches a non-archived bill', () => {
  const candidates = detectRecurringCandidates(monthlyHistory);
  expect(
    visibleRecurringCandidates({
      candidates,
      bills: [
        {
          name: 'Dialog',
          expectedAmountMinor: 250000,
          currency: 'LKR',
          cadence: 'monthly',
          archived: false,
        },
      ],
      dismissals: [],
    }),
  ).toEqual([]);
  expect(
    visibleRecurringCandidates({
      candidates,
      bills: [
        {
          name: 'Dialog',
          expectedAmountMinor: 250000,
          currency: 'LKR',
          cadence: 'monthly',
          archived: true,
        },
      ],
      dismissals: [],
    }),
  ).toHaveLength(1);
});

test('hides a dismissed candidate until the evidence set changes', () => {
  const candidates = detectRecurringCandidates(monthlyHistory);
  const dismissal: RecurrenceDismissal = {
    groupKey: 'payee:dialog:LKR:250000',
    amountMinor: 250000,
    currency: 'LKR',
    cadence: 'monthly',
    evidenceIds: ['t1', 't2', 't3'],
  };

  expect(
    visibleRecurringCandidates({
      candidates,
      bills: [],
      dismissals: [dismissal],
    }),
  ).toEqual([]);

  const later = detectRecurringCandidates([
    ...monthlyHistory,
    expense({ id: 't4', postedOn: '2026-04-10' }),
  ]);
  expect(
    visibleRecurringCandidates({
      candidates: later,
      bills: [],
      dismissals: [dismissal],
    }),
  ).toHaveLength(1);
});
