import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { BusinessPanel } from './business-panel';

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

test('empty books show the business surface without invented figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({ profiles: [] });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BusinessPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Business' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no businesses, clients, or invoices yet/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('creating and sending an invoice keeps unpaid totals distinct from posted cash', async () => {
  const user = userEvent.setup();
  let sent = false;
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
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/business/profiles' && init?.method === 'POST') {
        return jsonResponse({ id: 'biz-1' });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({
          profiles: [
            {
              id: 'biz-1',
              name: 'Studio',
              defaultCurrency: 'LKR',
              accountIds: ['cash-1'],
            },
          ],
        });
      }
      if (url.startsWith('/api/business/clients')) {
        return jsonResponse({
          clients: [{ id: 'client-1', businessId: 'biz-1', name: 'Acme' }],
        });
      }
      if (url.includes('/send') && init?.method === 'POST') {
        sent = true;
        return jsonResponse({ id: 'inv-1', status: 'sent' });
      }
      if (url.startsWith('/api/business/invoices') && init?.method === 'POST') {
        return jsonResponse({ id: 'inv-1' });
      }
      if (url.startsWith('/api/business/invoices')) {
        return jsonResponse({
          invoices: [
            {
              id: 'inv-1',
              clientId: 'client-1',
              totalMinor: 10000,
              currency: 'LKR',
              status: sent ? 'sent' : 'draft',
            },
          ],
        });
      }
      if (url.startsWith('/api/business/mileage')) {
        return jsonResponse({ mileage: [] });
      }
      if (url.startsWith('/api/business/pnl')) {
        return jsonResponse({
          incomeMinor: 0,
          expenseMinor: 0,
          profitMinor: 0,
        });
      }
      if (url.startsWith('/api/business/cash')) {
        return jsonResponse({
          postedCashMinor: 20000,
          unpaidInvoiceMinor: sent ? 10000 : 0,
          currency: 'LKR',
        });
      }
      if (url.startsWith('/api/business/tax-estimate')) {
        return jsonResponse({ status: 'unavailable' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BusinessPanel />);
  expect(
    await screen.findByText(/Invoice 100.00 LKR · draft/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Send invoice' }));
  expect(
    await screen.findByText(/Invoice 100.00 LKR · sent/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Posted business cash: 200.00 LKR/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Unpaid invoices: 100.00 LKR/)).toBeInTheDocument();
  expect(
    screen.getByText(
      /Tax estimate unavailable until a sourced rate table exists/,
    ),
  ).toBeInTheDocument();
});

test('mileage stays a log and unconverted P&L amounts stay visible', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            { id: 'cash-1', name: 'Cash tin', kind: 'cash', currency: 'LKR' },
          ],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [
            {
              id: 'inc-1',
              kind: 'income',
              originalAmountMinor: 5000,
              originalCurrency: 'LKR',
              reversed: false,
            },
          ],
        });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({
          profiles: [
            {
              id: 'biz-1',
              name: 'Studio',
              defaultCurrency: 'LKR',
              accountIds: ['cash-1'],
            },
          ],
        });
      }
      if (url.startsWith('/api/business/clients')) {
        return jsonResponse({ clients: [] });
      }
      if (url.startsWith('/api/business/invoices')) {
        return jsonResponse({ invoices: [] });
      }
      if (url.startsWith('/api/business/mileage')) {
        return jsonResponse({
          mileage: [
            {
              id: 'mile-1',
              tripOn: '2026-12-24',
              distanceMetres: 12500,
              purpose: 'Client visit',
              estimateMinor: 62500,
              linkedTransactionId: null,
            },
          ],
        });
      }
      if (url.startsWith('/api/business/pnl')) {
        return jsonResponse({
          incomeMinor: 0,
          expenseMinor: 0,
          profitMinor: 0,
          unconverted: [{ amountMinor: 2500, currency: 'USD', kind: 'income' }],
        });
      }
      if (url.startsWith('/api/business/cash')) {
        return jsonResponse({
          postedCashMinor: 20000,
          unpaidInvoiceMinor: 0,
          currency: 'LKR',
        });
      }
      if (url.startsWith('/api/business/tax-estimate')) {
        return jsonResponse({ status: 'unavailable', label: 'estimate' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BusinessPanel />);
  expect(
    await screen.findByText(/2026-12-24: 12500 m · Client visit/),
  ).toBeInTheDocument();
  expect(screen.getByText(/estimate 625.00 LKR/)).toBeInTheDocument();
  expect(
    screen.getByText(/Posted business cash: 200.00 LKR/),
  ).toBeInTheDocument();
  expect(screen.getByText(/P&L income 0.00 LKR/)).toBeInTheDocument();
  expect(
    screen.getByText(/25.00 USD income could not convert/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Link reimbursement' }),
  ).toBeInTheDocument();
});

test('linking a posted reimbursement does not treat mileage as cash', async () => {
  const user = userEvent.setup();
  let linked = false;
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
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [
            {
              id: 'inc-1',
              kind: 'income',
              originalAmountMinor: 5000,
              originalCurrency: 'LKR',
              reversed: false,
            },
          ],
        });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({
          profiles: [
            {
              id: 'biz-1',
              name: 'Studio',
              defaultCurrency: 'LKR',
              accountIds: ['cash-1'],
            },
          ],
        });
      }
      if (url.startsWith('/api/business/clients')) {
        return jsonResponse({ clients: [] });
      }
      if (url.startsWith('/api/business/invoices')) {
        return jsonResponse({ invoices: [] });
      }
      if (
        url.includes('/mileage/') &&
        url.includes('/link') &&
        init?.method === 'POST'
      ) {
        linked = true;
        return jsonResponse({ id: 'mile-1', linkedTransactionId: 'inc-1' });
      }
      if (url.startsWith('/api/business/mileage')) {
        return jsonResponse({
          mileage: [
            {
              id: 'mile-1',
              tripOn: '2026-12-24',
              distanceMetres: 12500,
              purpose: 'Client visit',
              estimateMinor: 62500,
              linkedTransactionId: linked ? 'inc-1' : null,
            },
          ],
        });
      }
      if (url.startsWith('/api/business/pnl')) {
        return jsonResponse({
          incomeMinor: 5000,
          expenseMinor: 0,
          profitMinor: 5000,
          unconverted: [],
        });
      }
      if (url.startsWith('/api/business/cash')) {
        return jsonResponse({
          postedCashMinor: 25000,
          unpaidInvoiceMinor: 0,
          currency: 'LKR',
        });
      }
      if (url.startsWith('/api/business/tax-estimate')) {
        return jsonResponse({ status: 'unavailable', label: 'estimate' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BusinessPanel />);
  expect(
    await screen.findByLabelText('Unreimbursed mileage'),
  ).toBeInTheDocument();
  await user.selectOptions(
    screen.getByLabelText('Unreimbursed mileage'),
    'mile-1',
  );
  await user.selectOptions(
    screen.getByLabelText('Posted reimbursement'),
    'inc-1',
  );
  await user.click(screen.getByRole('button', { name: 'Link reimbursement' }));
  expect(await screen.findByText(/· reimbursed/)).toBeInTheDocument();
  expect(
    screen.getByText(/Posted business cash: 250.00 LKR/),
  ).toBeInTheDocument();
});

test('shows the active business name after records exist', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            { id: 'cash-1', name: 'Cash tin', kind: 'cash', currency: 'LKR' },
          ],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({
          profiles: [
            {
              id: 'biz-1',
              name: 'Studio',
              defaultCurrency: 'LKR',
              accountIds: ['cash-1'],
            },
          ],
        });
      }
      if (url.startsWith('/api/business/clients')) {
        return jsonResponse({
          clients: [{ id: 'client-1', businessId: 'biz-1', name: 'Acme' }],
        });
      }
      if (url.startsWith('/api/business/invoices')) {
        return jsonResponse({ invoices: [] });
      }
      if (url.startsWith('/api/business/mileage')) {
        return jsonResponse({ mileage: [] });
      }
      if (url.startsWith('/api/business/pnl')) {
        return jsonResponse({
          incomeMinor: 0,
          expenseMinor: 0,
          profitMinor: 0,
        });
      }
      if (url.startsWith('/api/business/cash')) {
        return jsonResponse({
          postedCashMinor: 20000,
          unpaidInvoiceMinor: 0,
          currency: 'LKR',
        });
      }
      if (url.startsWith('/api/business/tax-estimate')) {
        return jsonResponse({ status: 'unavailable' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BusinessPanel />);
  expect(await screen.findByText(/Studio · LKR/)).toBeInTheDocument();
  expect(screen.getByText(/Linked accounts: Cash tin/)).toBeInTheDocument();
  expect(screen.getByText(/Clients: Acme/)).toBeInTheDocument();
});

test('reloads posted income when the payment select is focused', async () => {
  const user = userEvent.setup();
  let transactions: Array<{
    id: string;
    kind: string;
    originalAmountMinor: number;
    originalCurrency: string;
    reversed: boolean;
  }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [
            { id: 'cash-1', name: 'Cash tin', kind: 'cash', currency: 'LKR' },
          ],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({
          profiles: [
            {
              id: 'biz-1',
              name: 'Studio',
              defaultCurrency: 'LKR',
              accountIds: ['cash-1'],
            },
          ],
        });
      }
      if (url.startsWith('/api/business/clients')) {
        return jsonResponse({ clients: [] });
      }
      if (url.startsWith('/api/business/invoices')) {
        return jsonResponse({
          invoices: [
            {
              id: 'inv-1',
              clientId: 'client-1',
              totalMinor: 10000,
              currency: 'LKR',
              status: 'sent',
            },
          ],
        });
      }
      if (url.startsWith('/api/business/mileage')) {
        return jsonResponse({ mileage: [] });
      }
      if (url.startsWith('/api/business/pnl')) {
        return jsonResponse({
          incomeMinor: 0,
          expenseMinor: 0,
          profitMinor: 0,
        });
      }
      if (url.startsWith('/api/business/cash')) {
        return jsonResponse({
          postedCashMinor: 20000,
          unpaidInvoiceMinor: 10000,
          currency: 'LKR',
        });
      }
      if (url.startsWith('/api/business/tax-estimate')) {
        return jsonResponse({ status: 'unavailable' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BusinessPanel />);
  const postedIncome = await screen.findByLabelText('Posted income');
  expect(postedIncome.querySelector('option[value="inc-1"]')).toBeNull();

  transactions = [
    {
      id: 'inc-1',
      kind: 'income',
      originalAmountMinor: 10000,
      originalCurrency: 'LKR',
      reversed: false,
    },
  ];
  await user.click(postedIncome);
  await expect
    .poll(() => postedIncome.querySelector('option[value="inc-1"]'))
    .not.toBeNull();
});
