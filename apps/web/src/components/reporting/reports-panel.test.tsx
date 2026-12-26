import { mockReportDashboard } from '../../test/report-dashboard';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { ReportsPanel } from './reports-panel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: async () => body,
    text: async () => JSON.stringify(body),
    blob: async () => new Blob([JSON.stringify(body)]),
  };
}

const emptyOverview = {
  currency: 'LKR',
  fromOn: '2026-12-01',
  toOn: '2026-12-31',
  incomeMinor: 0,
  expenseMinor: 0,
  netMinor: 0,
  categories: [],
  uncategorisedMinor: 0,
  heatmap: [{ on: '2026-12-01', expenseMinor: 0 }],
  comparison: {
    currentMinor: 0,
    previousMinor: 0,
    deltaMinor: 0,
    previousFromOn: '2026-10-31',
    previousToOn: '2026-11-30',
  },
  unconverted: [] as Array<{
    transactionId: string;
    amountMinor: number;
    currency: string;
  }>,
  empty: true,
};

function stubReports(overview: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.startsWith('/api/reports/dashboard'))
        return mockReportDashboard(url);
      if (url.startsWith('/api/reports/overview')) {
        return jsonResponse(overview);
      }
      if (url.startsWith('/api/reports/budget')) {
        return jsonResponse({ status: 'unavailable' });
      }
      if (url.startsWith('/api/reports/cash')) {
        return jsonResponse({
          postedCashAndBank: [],
          projectedCash: { startingSpendableMinor: 0, months: [] },
        });
      }
      if (url.startsWith('/api/reports/investments')) {
        return jsonResponse({ status: 'unavailable' });
      }
      if (url.startsWith('/api/reports/business')) {
        return jsonResponse({ status: 'unavailable' });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [] });
      }
      if (url === '/api/budget/tags') {
        return jsonResponse({ tags: [] });
      }
      if (url === '/api/budget/periods') {
        return jsonResponse({ periods: [] });
      }
      if (url === '/api/investments/portfolios') {
        return jsonResponse({ portfolios: [] });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({ profiles: [] });
      }
      return jsonResponse({}, false);
    }),
  );
}

test('empty books show an honest empty reports state', async () => {
  stubReports(emptyOverview);
  render(<ReportsPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Reports' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no posted report figures yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('category, heatmap, and comparison figures appear beside numeric tables', async () => {
  stubReports({
    ...emptyOverview,
    empty: false,
    incomeMinor: 10000,
    expenseMinor: 2500,
    netMinor: 7500,
    categories: [{ categoryId: 'food', spentMinor: 2500 }],
    heatmap: [{ on: '2026-12-25', expenseMinor: 2500 }],
    comparison: {
      currentMinor: 2500,
      previousMinor: 1000,
      deltaMinor: 1500,
      previousFromOn: '2026-10-31',
      previousToOn: '2026-11-30',
    },
  });
  render(<ReportsPanel />);

  expect(await screen.findByText('Expense 25.00')).toBeInTheDocument();
  expect(
    screen.getByRole('table', { name: /spend by category/i }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('table', { name: /daily expense heatmap/i }),
  ).toBeInTheDocument();
  expect(screen.getByText('2026-12-25 · 25.00')).toBeInTheDocument();
  expect(
    screen.getByRole('table', { name: /prior range comparison/i }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /download csv/i }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /download json/i }),
  ).toBeInTheDocument();
  expect(screen.getByText(/budget report unavailable/i)).toBeInTheDocument();
  expect(screen.getByText(/posted cash and bank/i)).toBeInTheDocument();
  expect(screen.getByText(/projected cash:/i)).toBeInTheDocument();
});

test('category names refresh after a later ledger change', async () => {
  const categories: Array<{ id: string; name: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.startsWith('/api/reports/dashboard'))
        return mockReportDashboard(url);
      if (url.startsWith('/api/reports/overview')) {
        return jsonResponse({
          ...emptyOverview,
          empty: false,
          expenseMinor: 2500,
          netMinor: -2500,
          categories: [{ categoryId: 'food', spentMinor: 2500 }],
          heatmap: [{ on: '2026-12-25', expenseMinor: 2500 }],
          comparison: {
            currentMinor: 2500,
            previousMinor: 0,
            deltaMinor: 2500,
            previousFromOn: '2026-10-31',
            previousToOn: '2026-11-30',
          },
        });
      }
      if (url.startsWith('/api/reports/budget')) {
        return jsonResponse({ status: 'unavailable' });
      }
      if (url.startsWith('/api/reports/cash')) {
        return jsonResponse({
          postedCashAndBank: [],
          projectedCash: { startingSpendableMinor: 0, months: [] },
        });
      }
      if (url.startsWith('/api/reports/investments')) {
        return jsonResponse({ status: 'unavailable' });
      }
      if (url.startsWith('/api/reports/business')) {
        return jsonResponse({ status: 'unavailable' });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [...categories] });
      }
      if (url === '/api/budget/tags') {
        return jsonResponse({ tags: [] });
      }
      if (url === '/api/budget/periods') {
        return jsonResponse({ periods: [] });
      }
      if (url === '/api/investments/portfolios') {
        return jsonResponse({ portfolios: [] });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({ profiles: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ReportsPanel />);
  expect(await screen.findByText('Expense 25.00')).toBeInTheDocument();
  expect(screen.queryByText('Food')).not.toBeInTheDocument();

  categories.push({ id: 'food', name: 'Food' });
  window.dispatchEvent(new Event('monvra:ledger-changed'));

  expect(await screen.findByRole('cell', { name: 'Food' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Food' })).toBeInTheDocument();
});

test('a missing snapshot lists the amount as unconverted', async () => {
  stubReports({
    ...emptyOverview,
    empty: false,
    expenseMinor: 2500,
    netMinor: -2500,
    unconverted: [
      { transactionId: 'usd-1', amountMinor: 100, currency: 'USD' },
    ],
  });
  render(<ReportsPanel />);

  expect(await screen.findByText('Expense 25.00')).toBeInTheDocument();
  expect(
    screen.getByText(/1\.00 USD could not convert into LKR/i),
  ).toBeInTheDocument();
});

test('keyboard can change the date range', async () => {
  const user = userEvent.setup();
  stubReports(emptyOverview);
  render(<ReportsPanel />);

  const from = await screen.findByLabelText('From date');
  from.focus();
  await user.clear(from);
  await user.type(from, '2026-12-01');
  expect(from).toHaveValue('2026-12-01');
});
