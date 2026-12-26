import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import {
  saveLedgerDraft,
  type LedgerDraftScope,
} from '../../lib/ledger-drafts';
import { TransactionForm } from './transaction-form';

const scope: LedgerDraftScope = { userId: 'user-a', workspaceId: 'personal' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: async () => body,
  };
}

const cashAccount = {
  id: 'acct-cash',
  name: 'Cash tin',
  kind: 'cash',
  currency: 'LKR',
  balanceMinor: 0,
};

const foodCategory = {
  id: 'cat-food',
  name: 'Food',
  kind: 'expense',
  parentId: null,
};

test('empty history stays empty until the user posts', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [cashAccount] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [foodCategory] });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<TransactionForm draftScope={scope} />);

  expect(
    await screen.findByRole('heading', { name: 'Transactions' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no transactions yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/Market/)).not.toBeInTheDocument();
  expect(screen.queryByText(/2,500/)).not.toBeInTheDocument();
});

test('keyboard can complete a same-currency expense and show the derived balance', async () => {
  const user = userEvent.setup();
  const accounts = [{ ...cashAccount }];
  const transactions: Array<Record<string, unknown>> = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [foodCategory] });
      }
      if (url === '/api/ledger/transactions' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          amountMinor: number;
          currency: string;
          payee?: string;
        };
        expect(body.amountMinor).toBe(250000);
        expect(body.currency).toBe('LKR');
        accounts[0] = { ...cashAccount, balanceMinor: -250000 };
        const created = {
          id: 'txn-1',
          journalId: 'jnl-1',
          kind: 'expense',
          accountId: cashAccount.id,
          categoryId: foodCategory.id,
          originalAmountMinor: body.amountMinor,
          originalCurrency: body.currency,
          payee: body.payee ?? '',
          notes: '',
          balanceMinor: -250000,
          reversed: false,
        };
        transactions.push(created);
        return jsonResponse(created);
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<TransactionForm draftScope={scope} />);

  expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument();

  await user.selectOptions(
    screen.getByLabelText('Transaction kind'),
    'expense',
  );
  await user.selectOptions(screen.getByLabelText('Account'), 'acct-cash');
  await user.selectOptions(screen.getByLabelText('Category'), 'cat-food');
  await user.clear(screen.getByLabelText('Transaction amount'));
  await user.type(screen.getByLabelText('Transaction amount'), '2500.00');
  await user.type(screen.getByLabelText('Payee'), 'Market');
  screen.getByRole('button', { name: 'Post transaction' }).focus();
  await user.keyboard('{Enter}');

  expect(await screen.findByText('Market')).toBeInTheDocument();
  expect(screen.getByText(/2500\.00 LKR/)).toBeInTheDocument();
  expect(screen.getByText(/Cash tin · LKR · -2500\.00/)).toBeInTheDocument();
  expect(screen.queryByText(/no transactions yet/i)).not.toBeInTheDocument();
});

test('a missing cross-currency rate stays visible and does not invent a posting', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [
            { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
            { code: 'USD', name: 'US Dollar', minorUnit: 2 },
          ],
        });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            {
              id: 'acct-usd',
              name: 'USD cash',
              kind: 'cash',
              currency: 'USD',
              balanceMinor: 0,
            },
            {
              id: 'acct-lkr',
              name: 'LKR cash',
              kind: 'cash',
              currency: 'LKR',
              balanceMinor: 0,
            },
          ],
        });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [] });
      }
      if (url === '/api/ledger/transactions' && init?.method === 'POST') {
        return jsonResponse(
          {
            error: { code: 'missing_rate', message: 'No usable exchange rate' },
          },
          false,
        );
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument();

  await user.selectOptions(
    screen.getByLabelText('Transaction kind'),
    'transfer',
  );
  await user.selectOptions(screen.getByLabelText('From account'), 'acct-usd');
  await user.selectOptions(screen.getByLabelText('To account'), 'acct-lkr');
  await user.type(screen.getByLabelText('Transaction amount'), '10.00');
  await user.type(screen.getByLabelText('Destination amount'), '3052.50');
  await user.click(screen.getByRole('button', { name: 'Post transaction' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    /no usable exchange rate/i,
  );
  expect(screen.getByText(/no transactions yet/i)).toBeInTheDocument();
});

function stubLedgerFetch(options?: {
  accounts?: Array<typeof cashAccount>;
  onPost?: () => void;
}) {
  const accounts = options?.accounts ?? [{ ...cashAccount }];
  const transactions: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [foodCategory] });
      }
      if (url === '/api/ledger/transactions' && init?.method === 'POST') {
        options?.onPost?.();
        const body = JSON.parse(String(init.body)) as {
          amountMinor: number;
          currency: string;
          payee?: string;
        };
        accounts[0] = { ...cashAccount, balanceMinor: -body.amountMinor };
        const created = {
          id: 'txn-draft-post',
          journalId: 'jnl-draft-post',
          kind: 'expense',
          accountId: cashAccount.id,
          categoryId: foodCategory.id,
          originalAmountMinor: body.amountMinor,
          originalCurrency: body.currency,
          payee: body.payee ?? '',
          notes: '',
          balanceMinor: -body.amountMinor,
          reversed: false,
        };
        transactions.push(created);
        return jsonResponse(created);
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions });
      }
      return jsonResponse({}, false);
    }),
  );
}

test('saving a draft does not change the derived balance', async () => {
  const user = userEvent.setup();
  let posted = false;
  stubLedgerFetch({
    onPost: () => {
      posted = true;
    },
  });

  render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByText(/Cash tin · LKR · 0.00/)).toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Account'), 'acct-cash');
  await user.type(screen.getByLabelText('Transaction amount'), '25.00');
  await user.type(screen.getByLabelText('Payee'), 'Market');
  await user.click(screen.getByRole('button', { name: 'Save draft' }));

  expect(posted).toBe(false);
  expect(await screen.findByText(/Cash tin · LKR · 0.00/)).toBeInTheDocument();
  expect(screen.getByText(/no transactions yet/i)).toBeInTheDocument();
  expect(
    screen.getByText(/unposted draft saved on this device/i),
  ).toBeInTheDocument();
});

test('a saved draft is restored after reload without posting', async () => {
  const user = userEvent.setup();
  stubLedgerFetch();

  const first = render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument();
  await user.type(screen.getByLabelText('Transaction amount'), '25.00');
  await user.type(screen.getByLabelText('Payee'), 'Market');
  await user.click(screen.getByRole('button', { name: 'Save draft' }));
  first.unmount();

  render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByDisplayValue('25.00')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Market')).toBeInTheDocument();
  expect(screen.getByText(/Cash tin · LKR · 0.00/)).toBeInTheDocument();
  expect(screen.getByText(/no transactions yet/i)).toBeInTheDocument();
});

test('an enrolled user can post a refund that restores the derived balance', async () => {
  const user = userEvent.setup();
  const accounts = [{ ...cashAccount, balanceMinor: -250000 }];
  const transactions: Array<Record<string, unknown>> = [
    {
      id: 'txn-expense',
      kind: 'expense',
      accountName: cashAccount.name,
      originalAmountMinor: 250000,
      originalCurrency: 'LKR',
      payee: 'Market',
      reversed: false,
    },
  ];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [foodCategory] });
      }
      if (url === '/api/ledger/transactions' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          kind: string;
          categoryId?: string;
          amountMinor: number;
          currency: string;
          payee?: string;
        };
        expect(body.kind).toBe('refund');
        expect(body.categoryId).toBe(foodCategory.id);
        expect(body.amountMinor).toBe(250000);
        expect(body.currency).toBe('LKR');
        accounts[0] = { ...cashAccount, balanceMinor: 0 };
        const created = {
          id: 'txn-refund',
          journalId: 'jnl-refund',
          kind: 'refund',
          accountId: cashAccount.id,
          categoryId: foodCategory.id,
          originalAmountMinor: body.amountMinor,
          originalCurrency: body.currency,
          payee: body.payee ?? '',
          notes: '',
          balanceMinor: 0,
          reversed: false,
        };
        transactions.unshift({
          id: created.id,
          kind: created.kind,
          accountName: cashAccount.name,
          originalAmountMinor: created.originalAmountMinor,
          originalCurrency: created.originalCurrency,
          payee: created.payee,
          reversed: false,
        });
        return jsonResponse(created);
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByText('Market')).toBeInTheDocument();
  expect(screen.getByText(/Cash tin · LKR · -2500\.00/)).toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Transaction kind'), 'refund');
  await user.selectOptions(screen.getByLabelText('Account'), 'acct-cash');
  await user.selectOptions(screen.getByLabelText('Category'), 'cat-food');
  await user.clear(screen.getByLabelText('Transaction amount'));
  await user.type(screen.getByLabelText('Transaction amount'), '2500.00');
  await user.type(screen.getByLabelText('Payee'), 'Returned groceries');
  await user.click(screen.getByRole('button', { name: 'Post transaction' }));

  expect(await screen.findByText('Returned groceries')).toBeInTheDocument();
  expect(screen.getByText(/Cash tin · LKR · 0\.00/)).toBeInTheDocument();
});

test('posting a restored draft creates a journal and clears the draft', async () => {
  const user = userEvent.setup();
  stubLedgerFetch();

  const first = render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Category'), 'cat-food');
  await user.type(screen.getByLabelText('Transaction amount'), '25.00');
  await user.type(screen.getByLabelText('Payee'), 'Market');
  await user.click(screen.getByRole('button', { name: 'Save draft' }));
  first.unmount();

  render(<TransactionForm draftScope={scope} />);
  expect(await screen.findByDisplayValue('Market')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Post transaction' }));

  expect(await screen.findByText('Market')).toBeInTheDocument();
  expect(screen.getByText(/Cash tin · LKR · -25.00/)).toBeInTheDocument();
  expect(
    screen.queryByText(/unposted draft saved on this device/i),
  ).not.toBeInTheDocument();
});

test('switching users and workspaces clears the displayed draft', async () => {
  const user = userEvent.setup();
  stubLedgerFetch();
  await saveLedgerDraft(scope, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: 'acct-cash',
    amount: '25.00',
    payee: 'Private first draft',
    notes: '',
  });
  const view = render(<TransactionForm draftScope={scope} />);
  expect(
    await screen.findByDisplayValue('Private first draft'),
  ).toBeInTheDocument();

  view.rerender(
    <TransactionForm
      draftScope={{ userId: 'user-a', workspaceId: 'household-1' }}
    />,
  );
  expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument();
  expect(
    screen.queryByDisplayValue('Private first draft'),
  ).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Payee'), 'Unsaved household text');

  view.rerender(
    <TransactionForm
      draftScope={{ userId: 'user-b', workspaceId: 'personal' }}
    />,
  );
  expect(await screen.findByText(/no transactions yet/i)).toBeInTheDocument();
  expect(
    screen.queryByDisplayValue('Private first draft'),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByDisplayValue('Unsaved household text'),
  ).not.toBeInTheDocument();

  view.rerender(<TransactionForm draftScope={scope} />);
  expect(
    await screen.findByDisplayValue('Private first draft'),
  ).toBeInTheDocument();
});

test.each(['restore', 'delete'] as const)(
  'legacy draft can be explicitly handled: %s',
  async (action) => {
    const user = userEvent.setup();
    stubLedgerFetch();
    window.localStorage.setItem(
      'monvra-ledger-drafts',
      JSON.stringify([
        {
          id: 'legacy',
          date: '2026-12-23',
          kind: 'expense',
          accountId: 'acct-cash',
          amount: '12.00',
          payee: 'Older private draft',
          notes: '',
        },
      ]),
    );
    render(<TransactionForm draftScope={scope} />);
    expect(
      await screen.findByText(/An older draft exists/),
    ).toBeInTheDocument();
    expect(
      screen.queryByDisplayValue('Older private draft'),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem('monvra-ledger-drafts')).not.toBeNull();

    await user.click(
      screen.getByRole('button', {
        name:
          action === 'restore' ? 'Restore older draft' : 'Delete older draft',
      }),
    );
    expect(screen.queryByText(/An older draft exists/)).not.toBeInTheDocument();
    expect(window.localStorage.getItem('monvra-ledger-drafts')).toBeNull();
    if (action === 'restore') {
      expect(
        screen.getByDisplayValue('Older private draft'),
      ).toBeInTheDocument();
    } else {
      expect(
        screen.queryByDisplayValue('Older private draft'),
      ).not.toBeInTheDocument();
    }
  },
);
