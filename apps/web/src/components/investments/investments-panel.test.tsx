import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { InvestmentsPanel } from './investments-panel';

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

test('empty books show the investments surface without invented figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/investments/portfolios') {
        return jsonResponse({ portfolios: [] });
      }
      if (url === '/api/investments/securities') {
        return jsonResponse({ securities: [] });
      }
      if (url === '/api/investments/benchmarks') {
        return jsonResponse({ benchmarks: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<InvestmentsPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Investments' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no portfolios or securities yet/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('settlement accounts refresh after later cash accounts are created', async () => {
  const user = userEvent.setup();
  let accountsReady = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: accountsReady
            ? [
                {
                  id: 'cash-1',
                  name: 'Cash tin',
                  kind: 'cash',
                  currency: 'LKR',
                },
              ]
            : [],
        });
      }
      if (url === '/api/investments/portfolios') {
        return jsonResponse({ portfolios: [] });
      }
      if (url === '/api/investments/securities') {
        return jsonResponse({ securities: [] });
      }
      if (url === '/api/investments/benchmarks') {
        return jsonResponse({ benchmarks: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<InvestmentsPanel />);
  expect(
    await screen.findByLabelText('Settlement account'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('option', { name: 'Cash tin' }),
  ).not.toBeInTheDocument();
  accountsReady = true;
  await user.click(screen.getByLabelText('Settlement account'));
  expect(
    await screen.findByRole('option', { name: 'Cash tin' }),
  ).toBeInTheDocument();
});

test('recording a buy and a price shows market value distinct from posted cash', async () => {
  const user = userEvent.setup();
  let bought = false;
  let priced = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            { id: 'cash-1', name: 'Cash tin', kind: 'cash', currency: 'LKR' },
          ],
        });
      }
      if (url === '/api/investments/portfolios' && init?.method === 'POST') {
        return jsonResponse({ id: 'port-1' });
      }
      if (url === '/api/investments/portfolios') {
        return jsonResponse({
          portfolios: bought
            ? [
                {
                  id: 'port-1',
                  name: 'Brokerage',
                  quoteCurrency: 'LKR',
                  settlementAccountId: 'cash-1',
                },
              ]
            : [
                {
                  id: 'port-1',
                  name: 'Brokerage',
                  quoteCurrency: 'LKR',
                  settlementAccountId: 'cash-1',
                },
              ],
        });
      }
      if (url === '/api/investments/securities') {
        return jsonResponse({
          securities: [
            {
              id: 'sec-1',
              name: 'Example share',
              ticker: 'EXPL',
              quoteCurrency: 'LKR',
            },
          ],
        });
      }
      if (url === '/api/investments/trades' && init?.method === 'POST') {
        bought = true;
        return jsonResponse({ id: 'trade-1' });
      }
      if (url === '/api/investments/prices' && init?.method === 'POST') {
        priced = true;
        return jsonResponse({ id: 'price-1' });
      }
      if (url.startsWith('/api/investments/holdings')) {
        return jsonResponse({
          settlementCashMinor: 10000,
          holdings: bought
            ? [
                {
                  securityId: 'sec-1',
                  remainingQuantityScale: 1_000_000,
                  remainingCostMinor: 10000,
                  status: priced ? 'valued' : 'unvalued',
                  marketValueMinor: priced ? 12000 : undefined,
                  unrealisedGainMinor: priced ? 2000 : undefined,
                },
              ]
            : [],
          allocation: {
            valuedTotalMinor: priced ? 12000 : 0,
            rows: priced
              ? [
                  {
                    securityId: 'sec-1',
                    status: 'valued',
                    allocationBps: 10000,
                  },
                ]
              : [],
          },
        });
      }
      if (url.startsWith('/api/investments/returns')) {
        return jsonResponse({
          twr: { status: 'unavailable' },
          mwr: { status: 'unavailable' },
        });
      }
      if (url === '/api/investments/benchmarks') {
        return jsonResponse({ benchmarks: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<InvestmentsPanel />);
  expect(await screen.findByLabelText('Buy quantity')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Buy security'), 'sec-1');
  await user.type(screen.getByLabelText('Buy quantity'), '1');
  await user.type(screen.getByLabelText('Buy amount'), '100.00');
  await user.type(screen.getByLabelText('Buy date'), '2026-12-24');
  await user.click(screen.getByRole('button', { name: 'Record buy' }));
  expect(await screen.findByText(/unvalued/i)).toBeInTheDocument();
  expect(
    screen.getByText(/Posted settlement cash: 100.00 LKR/),
  ).toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Price security'), 'sec-1');
  await user.type(screen.getByLabelText('Unit price'), '120.00');
  await user.type(screen.getByLabelText('Price date'), '2026-12-24');
  await user.click(screen.getByRole('button', { name: 'Record price' }));
  expect(
    await screen.findByText(/market value 120.00 LKR/i),
  ).toBeInTheDocument();
  expect(screen.getByText(/allocation 10000 bps/i)).toBeInTheDocument();
  expect(
    screen.getByText(/Posted settlement cash: 100.00 LKR/),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Price CSV')).toBeInTheDocument();
  expect(screen.getByLabelText('Benchmark name')).toBeInTheDocument();
});
