import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { AccountList } from './account-list';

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

test('shows empty books without inventing balances', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [] });
      }
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<AccountList />);

  expect(
    await screen.findByRole('heading', { name: 'Accounts' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no accounts yet/i)).toBeInTheDocument();
  expect(screen.getByText(/no categories yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/1,000/)).not.toBeInTheDocument();
});

test('creates an account and a category and shows the derived zero balance', async () => {
  const user = userEvent.setup();
  const accounts: Array<Record<string, unknown>> = [];
  const categories: Array<Record<string, unknown>> = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      if (url === '/api/ledger/accounts' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, string>;
        const created = {
          id: 'acct-1',
          name: body.name,
          kind: body.kind,
          currency: body.currency,
          ledgerAccountId: 'la-1',
          archived: false,
          balanceMinor: 0,
        };
        accounts.push(created);
        return jsonResponse(created);
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts });
      }
      if (url === '/api/ledger/categories' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, string>;
        const created = {
          id: `cat-${categories.length + 1}`,
          name: body.name,
          kind: body.kind,
          parentId: body.parentId ?? null,
          ledgerAccountId: `cla-${categories.length + 1}`,
          archived: false,
        };
        categories.push(created);
        return jsonResponse(created);
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<AccountList />);

  expect(await screen.findByText(/no accounts yet/i)).toBeInTheDocument();
  await user.type(screen.getByLabelText('Account name'), 'Cash tin');
  await user.selectOptions(screen.getByLabelText('Account kind'), 'cash');
  await user.selectOptions(screen.getByLabelText('Account currency'), 'LKR');
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText('Cash tin')).toBeInTheDocument();
  expect(screen.getByText(/cash · LKR · 0\.00/i)).toBeInTheDocument();

  await user.type(screen.getByLabelText('Category name'), 'Food');
  await user.selectOptions(screen.getByLabelText('Category kind'), 'expense');
  await user.click(screen.getByRole('button', { name: 'Create category' }));

  expect(await screen.findAllByText('Food')).toHaveLength(2);
  expect(screen.getByText('expense')).toBeInTheDocument();
});
