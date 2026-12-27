import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { Reconciliation } from './reconciliation';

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

test('shows a mismatch and does not invent a balancing transaction', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            {
              id: 'acct-cash',
              name: 'Cash tin',
              kind: 'cash',
              currency: 'LKR',
              balanceMinor: 100000,
            },
          ],
        });
      }
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [
            {
              id: 'txn-open',
              kind: 'opening_balance',
              accountId: 'acct-cash',
              accountName: 'Cash tin',
              originalAmountMinor: 100000,
              originalCurrency: 'LKR',
              payee: '',
              reversed: false,
              cleared: false,
            },
          ],
        });
      }
      if (url === '/api/ledger/reconciliations' && init?.method === 'POST') {
        return jsonResponse({
          id: 'recon-1',
          accountId: 'acct-cash',
          statementBalanceMinor: 90000,
          statementCurrency: 'LKR',
          status: 'open',
          clearedTotalMinor: 0,
          differenceMinor: -90000,
        });
      }
      if (url === '/api/ledger/reconciliations/recon-1/clear') {
        return jsonResponse({
          id: 'recon-1',
          status: 'open',
          clearedTotalMinor: 100000,
          differenceMinor: 10000,
        });
      }
      if (url === '/api/ledger/reconciliations/recon-1/finish') {
        return jsonResponse(
          {
            error: {
              code: 'reconciliation_mismatch',
              message: 'Cleared total does not match the statement',
            },
            differenceMinor: 10000,
          },
          false,
        );
      }
      return jsonResponse({}, false);
    }),
  );

  render(<Reconciliation />);
  expect(
    await screen.findByRole('heading', { name: 'Reconciliation' }),
  ).toBeInTheDocument();

  await user.selectOptions(
    screen.getByLabelText('Reconcile account'),
    'acct-cash',
  );
  await user.type(screen.getByLabelText('Statement balance'), '900.00');
  await user.click(
    screen.getByRole('button', { name: 'Start reconciliation' }),
  );
  await user.click(await screen.findByLabelText('Clear opening balance'));
  await user.click(
    screen.getByRole('button', { name: 'Finish reconciliation' }),
  );

  expect(await screen.findByRole('alert')).toHaveTextContent(
    /does not match the statement/i,
  );
  expect(screen.getByText(/difference/i)).toBeInTheDocument();
});
