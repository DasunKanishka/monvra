import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { TransactionForm } from './transaction-form';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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

  render(<TransactionForm />);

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

  render(<TransactionForm />);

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

  render(<TransactionForm />);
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
