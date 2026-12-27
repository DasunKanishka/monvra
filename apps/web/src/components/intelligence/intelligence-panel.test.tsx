import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { IntelligencePanel } from './intelligence-panel';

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

test('empty books show the intelligence surface without invented figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/intelligence/merchants') {
        return jsonResponse({ merchants: [] });
      }
      if (url === '/api/intelligence/rules') {
        return jsonResponse({ rules: [] });
      }
      if (url === '/api/intelligence/suggestions') {
        return jsonResponse({ suggestions: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [] });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/intelligence/health-score') {
        return jsonResponse({
          status: 'unavailable',
          scoreBasisPoints: null,
          factors: [
            {
              id: 'savings_rate',
              available: false,
              resultBasisPoints: null,
              inputs: {},
            },
          ],
        });
      }
      if (url === '/api/intelligence/insights') {
        return jsonResponse({ insights: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<IntelligencePanel />);

  expect(
    await screen.findByRole('heading', { name: 'Intelligence' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no merchants, rules, or suggestions yet/i),
  ).toBeInTheDocument();
  expect(screen.getByText(/health score unavailable/i)).toBeInTheDocument();
  expect(
    screen.getByText(/generative answers unavailable/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('creating a merchant and accepting a category keeps the cash balance visible', async () => {
  const user = userEvent.setup();
  let accepted = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/intelligence/merchants' && init?.method === 'POST') {
        return jsonResponse({ id: 'm1', displayName: 'Corner stall' });
      }
      if (url === '/api/intelligence/merchants') {
        return jsonResponse({
          merchants: accepted
            ? [{ id: 'm1', displayName: 'Corner stall', aliases: [] }]
            : [{ id: 'm1', displayName: 'Corner stall', aliases: [] }],
        });
      }
      if (url === '/api/intelligence/rules') {
        return jsonResponse({ rules: [{ id: 'r1', priority: 10 }] });
      }
      if (url === '/api/intelligence/suggestions') {
        return jsonResponse({
          suggestions: accepted
            ? []
            : [
                {
                  transactionId: 'txn-1',
                  payee: 'Corner stall',
                  rawDescription: 'Corner stall',
                  categoryId: null,
                  suggestedMerchantId: 'm1',
                  suggestedCategoryId: 'food',
                },
              ],
        });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [{ id: 'food', name: 'Food' }] });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            {
              id: 'cash-1',
              name: 'Cash tin',
              kind: 'cash',
              currency: 'LKR',
              balanceMinor: 17500,
            },
          ],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [
            {
              id: 'txn-1',
              kind: 'expense',
              payee: 'Corner stall',
              categoryId: accepted ? 'food' : null,
              reversed: false,
            },
          ],
        });
      }
      if (url === '/api/intelligence/health-score') {
        return jsonResponse({
          status: 'available',
          scoreBasisPoints: 7500,
          factors: [
            {
              id: 'savings_rate',
              available: true,
              resultBasisPoints: 7500,
              inputs: { incomeMinor: 20000, expenseMinor: 5000 },
            },
          ],
        });
      }
      if (url === '/api/intelligence/insights') {
        return jsonResponse({
          insights: [
            {
              kind: 'uncategorised_spend',
              summary: 'Uncategorised posted spend is 2500 LKR minor units.',
            },
          ],
        });
      }
      if (
        url === '/api/intelligence/transactions/txn-1/category' &&
        init?.method === 'POST'
      ) {
        accepted = true;
        return jsonResponse({ transactionId: 'txn-1', categoryId: 'food' });
      }
      if (url === '/api/intelligence/assistant' && init?.method === 'POST') {
        return jsonResponse({
          status: 'available',
          label: 'calculated',
          amountMinor: 12000,
          currency: 'LKR',
          generative: 'unavailable',
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<IntelligencePanel />);

  expect(
    await screen.findByText(/Corner stall · Uncategorised/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Cash tin · LKR · 175.00/)).toBeInTheDocument();
  expect(
    screen.getByText(/Corner stall · unapplied suggestion/i),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/explained score: 7500 basis points/i),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/uncategorised posted spend is 2500 LKR minor units/i),
  ).toBeInTheDocument();

  expect(screen.getByText(/Corner stall · Uncategorised/)).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Accept category Food' }),
  );
  expect(
    await screen.findByText(/Cash tin · LKR · 175.00/),
  ).toBeInTheDocument();
  expect(await screen.findByText(/Corner stall · Food/)).toBeInTheDocument();
  expect(
    screen.queryByText(/Corner stall · unapplied suggestion/i),
  ).not.toBeInTheDocument();

  await user.type(screen.getByLabelText('Assistant query'), 'safe to spend');
  await user.click(screen.getByRole('button', { name: 'Ask assistant' }));
  expect(await screen.findByText(/calculated 120.00 LKR/i)).toBeInTheDocument();
  expect(
    screen.getByText(/generative answers unavailable/i),
  ).toBeInTheDocument();
});
