import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { BudgetPanel } from './budget-panel';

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

const currencies = {
  currencies: [{ code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 }],
};

test('empty books show the budget surface without invented figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/budget/periods') {
        return jsonResponse({ periods: [] });
      }
      if (url === '/api/budget/envelopes') {
        return jsonResponse({ envelopes: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [] });
      }
      if (url === '/api/currencies') {
        return jsonResponse(currencies);
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      if (url === '/api/budget/tags') {
        return jsonResponse({ tags: [] });
      }
      if (url === '/api/planning/safe-to-spend') {
        return jsonResponse({
          unallocatedMinor: 0,
          reservedMinor: 0,
          unpaidBillsMinor: 0,
          loanPaymentsDueMinor: 0,
          goalContributionsMinor: 0,
          coveredByEnvelopeMinor: 0,
          planningCommitmentsMinor: 0,
          planningPending: false,
          safeToSpendMinor: 0,
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BudgetPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Budgets' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no budget periods yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/safe to spend/i)).not.toBeInTheDocument();
});

test('creates a period, maps an envelope, allocates, and shows spent remaining and safe-to-spend terms', async () => {
  const user = userEvent.setup();
  const periods: Array<{
    id: string;
    startOn: string;
    endOn: string;
    currency: string;
    status: string;
  }> = [];
  const envelopes: Array<{
    id: string;
    name: string;
    categoryId: string | null;
    rolloverMode: string;
    archived: boolean;
  }> = [];
  let allocatedMinor = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse(currencies);
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      if (url === '/api/budget/tags') {
        return jsonResponse({ tags: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({
          categories: [
            { id: 'cat-food', name: 'Food', kind: 'expense', parentId: null },
          ],
        });
      }
      if (url === '/api/budget/periods' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          startOn: string;
          endOn: string;
        };
        const period = {
          id: 'period-1',
          startOn: body.startOn,
          endOn: body.endOn,
          currency: 'LKR',
          status: 'open',
        };
        periods.push(period);
        return jsonResponse(period);
      }
      if (url === '/api/budget/periods') {
        return jsonResponse({ periods });
      }
      if (url === '/api/budget/envelopes' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          name: string;
          categoryId?: string;
        };
        const envelope = {
          id: 'env-food',
          name: body.name,
          categoryId: body.categoryId ?? null,
          rolloverMode: 'none',
          archived: false,
        };
        envelopes.push(envelope);
        return jsonResponse(envelope);
      }
      if (url === '/api/budget/envelopes') {
        return jsonResponse({ envelopes });
      }
      if (url === '/api/budget/allocations' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          allocatedMinor: number;
        };
        allocatedMinor = body.allocatedMinor;
        return jsonResponse(body);
      }
      if (url === '/api/budget/periods/period-1') {
        return jsonResponse({
          period: periods[0],
          postedIncomeMinor: 20000,
          allocatedMinor,
          availableToAllocateMinor: 20000 - allocatedMinor,
          uncategorisedSpentMinor: 0,
          envelopes: envelopes.map((envelope) => ({
            id: envelope.id,
            name: envelope.name,
            categoryId: envelope.categoryId,
            rolloverMode: envelope.rolloverMode,
            allocatedMinor,
            rolloverMinor: 0,
            spentMinor: 2500,
            availableMinor: allocatedMinor - 2500,
          })),
          unconverted: [],
          watchlists: [],
          alerts: [],
          safeToSpend: {
            postedIncomeMinor: 20000,
            allocatedMinor,
            rolloverMinor: 0,
            spentMinor: 2500,
            unallocatedMinor: 20000 - allocatedMinor,
            reservedMinor: Math.max(allocatedMinor - 2500, 0),
            planningCommitmentsMinor: 0,
            planningPending: true,
            safeToSpendMinor:
              20000 - allocatedMinor + Math.max(allocatedMinor - 2500, 0),
          },
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BudgetPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Budgets' }),
  ).toBeInTheDocument();

  await user.type(screen.getByLabelText('Period start'), '2026-12-01');
  await user.type(screen.getByLabelText('Period end'), '2026-12-31');
  await user.click(screen.getByRole('button', { name: 'Create period' }));

  await user.type(screen.getByLabelText('Envelope name'), 'Food');
  await user.selectOptions(
    screen.getByLabelText('Envelope category'),
    'cat-food',
  );
  await user.click(screen.getByRole('button', { name: 'Create envelope' }));

  await user.selectOptions(
    screen.getByLabelText('Allocate envelope'),
    'env-food',
  );
  await user.type(screen.getByLabelText('Allocation amount'), '100.00');
  await user.click(screen.getByRole('button', { name: 'Allocate' }));

  expect(
    await screen.findByText(
      /Allocated 100\.00 LKR · Spent 25\.00 LKR · Remaining 75\.00 LKR/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getAllByText(/posted income 200\.00 LKR/i).length,
  ).toBeGreaterThan(0);
  expect(screen.getByText(/unallocated 100\.00 LKR/i)).toBeInTheDocument();
  expect(
    screen.getByText(/full safe-to-spend subtracts unpaid bills/i),
  ).toBeInTheDocument();
});

test('creates a tag and watchlist and shows overspend and watchlist alerts', async () => {
  const user = userEvent.setup();
  const tags: Array<{ id: string; name: string }> = [];
  const watchlists: Array<{ id: string; name: string }> = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse(currencies);
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({
          categories: [
            { id: 'cat-food', name: 'Food', kind: 'expense', parentId: null },
          ],
        });
      }
      if (url === '/api/budget/periods') {
        return jsonResponse({
          periods: [
            {
              id: 'period-1',
              startOn: '2026-12-01',
              endOn: '2026-12-31',
              currency: 'LKR',
              status: 'open',
            },
          ],
        });
      }
      if (url === '/api/budget/envelopes') {
        return jsonResponse({
          envelopes: [
            {
              id: 'env-food',
              name: 'Food',
              categoryId: 'cat-food',
              rolloverMode: 'none',
              archived: false,
            },
          ],
        });
      }
      if (url === '/api/budget/tags' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { name: string };
        const tag = { id: 'tag-1', name: body.name };
        tags.push(tag);
        return jsonResponse(tag);
      }
      if (url === '/api/budget/tags') {
        return jsonResponse({ tags });
      }
      if (url === '/api/budget/watchlists' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { name: string };
        const watchlist = { id: 'watch-1', name: body.name };
        watchlists.push(watchlist);
        return jsonResponse(watchlist);
      }
      if (url === '/api/budget/watchlists') {
        return jsonResponse({ watchlists });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [
            {
              id: 'txn-1',
              payee: 'Market Stall',
              originalAmountMinor: 2500,
              originalCurrency: 'LKR',
              excludedFromBudget: false,
            },
          ],
        });
      }
      if (url === '/api/budget/periods/period-1') {
        return jsonResponse({
          period: {
            id: 'period-1',
            startOn: '2026-12-01',
            endOn: '2026-12-31',
            currency: 'LKR',
            status: 'open',
          },
          postedIncomeMinor: 0,
          allocatedMinor: 1000,
          availableToAllocateMinor: -1000,
          uncategorisedSpentMinor: 0,
          envelopes: [
            {
              id: 'env-food',
              name: 'Food',
              categoryId: 'cat-food',
              rolloverMode: 'none',
              allocatedMinor: 1000,
              rolloverMinor: 0,
              spentMinor: 2500,
              availableMinor: -1500,
            },
          ],
          unconverted: [],
          watchlists: watchlists.map((watchlist) => ({
            id: watchlist.id,
            name: watchlist.name,
            totalMinor: 2500,
            periodAmountMinor: 1000,
            breached: true,
            matches: [
              {
                transactionId: 'txn-1',
                payee: 'Market Stall',
                amountMinor: 2500,
              },
            ],
          })),
          alerts: [
            { kind: 'envelope_overspend', envelopeId: 'env-food' },
            ...(watchlists.length > 0
              ? [{ kind: 'watchlist_breach', watchlistId: 'watch-1' }]
              : []),
          ],
          safeToSpend: {
            postedIncomeMinor: 0,
            allocatedMinor: 1000,
            rolloverMinor: 0,
            spentMinor: 2500,
            unallocatedMinor: -1000,
            reservedMinor: 0,
            planningCommitmentsMinor: 0,
            planningPending: true,
            safeToSpendMinor: -1000,
          },
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<BudgetPanel />);

  expect(await screen.findByText(/envelope overspend/i)).toBeInTheDocument();

  await user.type(screen.getByLabelText('Tag name'), 'market');
  await user.click(screen.getByRole('button', { name: 'Create tag' }));
  expect(await screen.findByText('market')).toBeInTheDocument();

  await user.type(screen.getByLabelText('Watchlist name'), 'Market');
  await user.selectOptions(screen.getByLabelText('Watchlist tag'), 'tag-1');
  await user.type(screen.getByLabelText('Watchlist period amount'), '10.00');
  await user.click(screen.getByRole('button', { name: 'Create watchlist' }));

  expect(await screen.findByText(/watchlist breach/i)).toBeInTheDocument();
  expect(screen.getByText(/Market Stall/)).toBeInTheDocument();
  expect(screen.getByText(/period total 25\.00 LKR/i)).toBeInTheDocument();
});
