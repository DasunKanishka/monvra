import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { PayoffPanel } from './payoff-panel';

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

test('empty books show an honest empty payoff state', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/planning/loans') {
        return jsonResponse({ loans: [] });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<PayoffPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Loan payoff' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no outstanding loans or cards yet/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('saves card terms, enters an extra amount, and shows both strategies', async () => {
  const user = userEvent.setup();
  let termsSaved = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/planning/loans') {
        return jsonResponse({
          loans: [
            {
              id: 'loan-small',
              name: 'Small loan',
              remainingPrincipalMinor: 40000,
              paymentMinor: 10000,
              currency: 'LKR',
            },
            {
              id: 'loan-large',
              name: 'Large loan',
              remainingPrincipalMinor: 80000,
              paymentMinor: 10000,
              currency: 'LKR',
            },
          ],
        });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            {
              id: 'card-1',
              name: 'Visa',
              kind: 'credit_card',
              currency: 'LKR',
              balanceMinor: 120000,
            },
          ],
        });
      }
      if (
        url === '/api/planning/payoff/cards/card-1' &&
        init?.method === 'PUT'
      ) {
        termsSaved = true;
        return jsonResponse({
          financialAccountId: 'card-1',
          rateNumerator: 12,
          rateDenominator: 100,
          minimumPaymentMinor: 5000,
          currency: 'LKR',
          nextDueOn: '2026-12-26',
        });
      }
      if (url.startsWith('/api/planning/payoff') && !init?.method) {
        if (!termsSaved) {
          return jsonResponse(
            { error: { message: 'Card payoff terms are missing' } },
            false,
          );
        }
        return jsonResponse({
          extraMinor: 5000,
          currency: 'LKR',
          debts: [
            { id: 'loan-small', name: 'Small loan' },
            { id: 'loan-large', name: 'Large loan' },
            { id: 'card-1', name: 'Visa' },
          ],
          snowball: {
            payoffOn: '2027-06-26',
            totalInterestMinor: 12000,
          },
          avalanche: {
            payoffOn: '2027-05-26',
            totalInterestMinor: 9000,
          },
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<PayoffPanel />);
  expect(
    await screen.findByLabelText('Visa annual interest percent'),
  ).toBeInTheDocument();
  await user.type(screen.getByLabelText('Visa annual interest percent'), '12');
  await user.type(screen.getByLabelText('Visa minimum payment'), '50.00');
  await user.type(screen.getByLabelText('Visa next due'), '2026-12-26');
  await user.click(screen.getByRole('button', { name: 'Save Visa terms' }));
  await user.clear(screen.getByLabelText('Monthly extra'));
  await user.type(screen.getByLabelText('Monthly extra'), '50.00');
  await user.click(screen.getByRole('button', { name: 'Run payoff planner' }));
  expect(
    await screen.findByText(/Snowball · payoff 2027-06-26/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Avalanche · payoff 2027-05-26/)).toBeInTheDocument();
});

test('read-only planning hides card-term saves', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/planning/loans') {
        return jsonResponse({ loans: [] });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            {
              id: 'card-1',
              name: 'Visa',
              kind: 'credit_card',
              currency: 'LKR',
              balanceMinor: 120000,
            },
          ],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<PayoffPanel readOnly />);
  expect(await screen.findByText(/Visa · remaining/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Save Visa terms' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Run payoff planner' }),
  ).toBeInTheDocument();
});
