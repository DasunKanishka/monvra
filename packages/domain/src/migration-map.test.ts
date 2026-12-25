import { expect, test } from 'vitest';
import { mapActualExport, mapFireflyExport } from './migration-map.js';

test('maps a LKR Actual expense onto an integer migration transaction', () => {
  const draft = mapActualExport({
    defaultCurrency: 'LKR',
    fallbackCurrency: 'LKR',
    accounts: [
      {
        id: 'acct-cash',
        name: 'Cash tin',
        type: 'cash',
        closed: false,
        tombstone: false,
      },
    ],
    categories: [
      {
        id: 'cat-food',
        name: 'Food',
        isIncome: false,
        tombstone: false,
      },
    ],
    payees: [{ id: 'payee-market', name: 'Market', tombstone: false }],
    transactions: [
      {
        id: 'txn-1',
        date: 20261223,
        accountId: 'acct-cash',
        amountTimes100: -2500,
        categoryId: 'cat-food',
        payeeId: 'payee-market',
        notes: '',
        transferId: null,
        parentId: null,
        isParent: false,
        isChild: false,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
    ],
    budgets: [],
    tags: [],
    rules: [],
    schedules: [],
  });

  expect(draft.transactions).toEqual([
    expect.objectContaining({
      postedOn: '2026-12-23',
      amountMinor: -2500,
      currency: 'LKR',
      description: 'Market',
      kind: 'expense',
      accountSourceId: 'acct-cash',
      categorySourceId: 'cat-food',
    }),
  ]);
});

test('maps a LKR Firefly withdrawal onto an integer migration transaction', () => {
  const draft = mapFireflyExport({
    fallbackCurrency: 'LKR',
    transactions: [
      {
        type: 'Withdrawal',
        currency_code: 'LKR',
        amount: '-25.00',
        date: '2026-12-23T10:00:00+05:30',
        description: 'Market',
        source_name: 'Cash tin',
        source_type: 'Asset account',
        destination_name: 'Market',
        destination_type: 'Expense account',
        category: 'Food',
        budget: '',
        bill: '',
        tags: '',
        notes: '',
      },
    ],
  });

  expect(draft.transactions).toEqual([
    expect.objectContaining({
      postedOn: '2026-12-23',
      amountMinor: -2500,
      currency: 'LKR',
      description: 'Market',
      kind: 'expense',
    }),
  ]);
  expect(draft.accounts.map((account) => account.name)).toContain('Cash tin');
});

test('maps Actual transfers, splits, and opening balances to ledger kinds', () => {
  const draft = mapActualExport({
    defaultCurrency: 'LKR',
    fallbackCurrency: 'LKR',
    accounts: [
      {
        id: 'acct-cash',
        name: 'Cash tin',
        type: 'cash',
        closed: false,
        tombstone: false,
      },
      {
        id: 'acct-bank',
        name: 'Bank',
        type: 'checking',
        closed: false,
        tombstone: false,
      },
    ],
    categories: [
      {
        id: 'cat-food',
        name: 'Food',
        isIncome: false,
        tombstone: false,
      },
      {
        id: 'cat-travel',
        name: 'Travel',
        isIncome: false,
        tombstone: false,
      },
    ],
    payees: [
      { id: 'payee-open', name: 'Opening', tombstone: false },
      { id: 'payee-split', name: 'Shop', tombstone: false },
    ],
    transactions: [
      {
        id: 'txn-open',
        date: 20261201,
        accountId: 'acct-cash',
        amountTimes100: 100000,
        categoryId: null,
        payeeId: 'payee-open',
        notes: '',
        transferId: null,
        parentId: null,
        isParent: false,
        isChild: false,
        startingBalance: true,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
      {
        id: 'txn-out',
        date: 20261210,
        accountId: 'acct-cash',
        amountTimes100: -5000,
        categoryId: null,
        payeeId: null,
        notes: '',
        transferId: 'txn-in',
        parentId: null,
        isParent: false,
        isChild: false,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
      {
        id: 'txn-in',
        date: 20261210,
        accountId: 'acct-bank',
        amountTimes100: 5000,
        categoryId: null,
        payeeId: null,
        notes: '',
        transferId: 'txn-out',
        parentId: null,
        isParent: false,
        isChild: false,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
      {
        id: 'txn-parent',
        date: 20261212,
        accountId: 'acct-cash',
        amountTimes100: -3000,
        categoryId: null,
        payeeId: 'payee-split',
        notes: '',
        transferId: null,
        parentId: null,
        isParent: true,
        isChild: false,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
      {
        id: 'txn-child-a',
        date: 20261212,
        accountId: 'acct-cash',
        amountTimes100: -1000,
        categoryId: 'cat-food',
        payeeId: 'payee-split',
        notes: '',
        transferId: null,
        parentId: 'txn-parent',
        isParent: false,
        isChild: true,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
      {
        id: 'txn-child-b',
        date: 20261212,
        accountId: 'acct-cash',
        amountTimes100: -2000,
        categoryId: 'cat-travel',
        payeeId: 'payee-split',
        notes: '',
        transferId: null,
        parentId: 'txn-parent',
        isParent: false,
        isChild: true,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: false,
      },
    ],
    budgets: [],
    tags: [],
    rules: [],
    schedules: [],
  });

  expect(draft.transactions.map((row) => row.kind).sort()).toEqual([
    'expense',
    'opening_balance',
    'transfer',
  ]);
  const split = draft.transactions.find((row) => row.sourceId === 'txn-parent');
  expect(split?.splits).toEqual([
    { categorySourceId: 'cat-food', amountMinor: -1000 },
    { categorySourceId: 'cat-travel', amountMinor: -2000 },
  ]);
});

test('reports Actual rules and schedules and omits tombstoned rows', () => {
  const draft = mapActualExport({
    defaultCurrency: 'LKR',
    fallbackCurrency: 'LKR',
    accounts: [
      {
        id: 'acct-cash',
        name: 'Cash tin',
        type: 'cash',
        closed: false,
        tombstone: false,
      },
    ],
    categories: [],
    payees: [],
    transactions: [
      {
        id: 'txn-dead',
        date: 20261223,
        accountId: 'acct-cash',
        amountTimes100: -100,
        categoryId: null,
        payeeId: null,
        notes: '',
        transferId: null,
        parentId: null,
        isParent: false,
        isChild: false,
        startingBalance: false,
        cleared: true,
        reconciled: false,
        tombstone: true,
      },
    ],
    budgets: [],
    tags: [],
    rules: [{ id: 'rule-1', name: 'Market to Food' }],
    schedules: [{ id: 'sched-1', name: 'Rent' }],
  });

  expect(draft.transactions).toEqual([]);
  expect(draft.report).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        sourceKind: 'transaction',
        sourceId: 'txn-dead',
        imported: false,
      }),
      expect.objectContaining({
        sourceKind: 'rule',
        sourceId: 'rule-1',
        imported: false,
      }),
      expect.objectContaining({
        sourceKind: 'schedule',
        sourceId: 'sched-1',
        imported: false,
      }),
    ]),
  );
});

test('reports Firefly bills and piggy banks and still maps the withdrawal', () => {
  const draft = mapFireflyExport({
    fallbackCurrency: 'LKR',
    transactions: [
      {
        type: 'Withdrawal',
        currency_code: 'LKR',
        amount: '-25.00',
        date: '2026-12-23',
        description: 'Market',
        source_name: 'Cash tin',
        source_type: 'Asset account',
        destination_name: 'Market',
        destination_type: 'Expense account',
        category: 'Food',
        budget: '',
        bill: 'Rent',
        tags: 'groceries',
        notes: '',
      },
    ],
    bills: [{ name: 'Rent' }],
    piggies: [{ name: 'Emergency' }],
  });

  expect(draft.transactions).toHaveLength(1);
  expect(draft.tags.map((tag) => tag.name)).toContain('groceries');
  expect(draft.report).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        sourceKind: 'bill',
        imported: false,
      }),
      expect.objectContaining({
        sourceKind: 'piggy_bank',
        imported: false,
      }),
    ]),
  );
});

test('fails closed when a required Actual amount cannot be mapped', () => {
  expect(() =>
    mapActualExport({
      defaultCurrency: 'LKR',
      fallbackCurrency: 'LKR',
      accounts: [
        {
          id: 'acct-cash',
          name: 'Cash tin',
          type: 'cash',
          closed: false,
          tombstone: false,
        },
      ],
      categories: [],
      payees: [],
      transactions: [
        {
          id: 'txn-bad',
          date: 20261223,
          accountId: 'acct-cash',
          amountTimes100: 0,
          categoryId: null,
          payeeId: null,
          notes: '',
          transferId: null,
          parentId: null,
          isParent: false,
          isChild: false,
          startingBalance: false,
          cleared: true,
          reconciled: false,
          tombstone: false,
        },
      ],
      budgets: [],
      tags: [],
      rules: [],
      schedules: [],
    }),
  ).toThrow(/amount/i);
});
