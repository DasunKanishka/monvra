import { mockReportDashboard } from '../test/report-dashboard';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from './app';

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

test('signed-out visitors see auth screens and not the workspace', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/health') {
        return jsonResponse({
          ok: true,
          service: 'monvra-api',
          persistence: 'up',
        });
      }
      if (url === '/api/auth/get-session') {
        return jsonResponse(null);
      }
      return jsonResponse({}, false);
    }),
  );

  render(<App />);

  expect(
    await screen.findByRole('heading', { name: 'Sign in' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Create an account' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Account recovery' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /email reset is unavailable until a sending domain is authorised/i,
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Foundation' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('signed-in users without TOTP cannot open the workspace and can log out', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/health') {
      return jsonResponse({
        ok: true,
        service: 'monvra-api',
        persistence: 'up',
      });
    }
    if (url === '/api/auth/get-session') {
      return jsonResponse({
        user: { email: 'owner@example.com', twoFactorEnabled: false },
        session: { id: 'session-1' },
      });
    }
    if (url === '/api/auth/sign-out' && init?.method === 'POST') {
      return jsonResponse({ success: true });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<App />);

  expect(
    await screen.findByRole('heading', {
      name: 'Enroll an authenticator',
    }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Foundation' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Budgets' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Planning' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Investments' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Business' })).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Intelligence' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Household' })).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Developer-platform' }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Household — unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Imports — unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Budgets — unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Planning — unavailable/)).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/sign-out',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
});

test('password sign-in with TOTP enabled shows the challenge form', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/health') {
        return jsonResponse({
          ok: true,
          service: 'monvra-api',
          persistence: 'up',
        });
      }
      if (url === '/api/auth/get-session') {
        return jsonResponse(null);
      }
      if (url === '/api/auth/sign-in/email' && init?.method === 'POST') {
        return jsonResponse({ twoFactorRedirect: true });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<App />);

  const signIn = (
    await screen.findByRole('heading', { name: 'Sign in' })
  ).closest('section');
  expect(signIn).toBeTruthy();
  await user.type(within(signIn!).getByLabelText('Email'), 'owner@example.com');
  await user.type(
    within(signIn!).getByLabelText('Password'),
    'correct-horse-battery',
  );
  await user.click(within(signIn!).getByRole('button', { name: 'Sign in' }));

  expect(
    await screen.findByRole('heading', { name: 'Second factor required' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Authenticator code')).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Foundation' }),
  ).not.toBeInTheDocument();
});

test('a passkey session still requires TOTP before the workspace opens', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/health') {
        return jsonResponse({
          ok: true,
          service: 'monvra-api',
          persistence: 'up',
        });
      }
      if (url === '/api/auth/get-session') {
        return jsonResponse({
          user: { email: 'owner@example.com', twoFactorEnabled: true },
          session: { id: 'session-1', twoFactorVerified: false },
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<App />);

  expect(
    await screen.findByRole('heading', { name: 'Second factor required' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Foundation' }),
  ).not.toBeInTheDocument();
});

test('the signed-in shell shows no fake finance figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/health') {
        return jsonResponse({
          ok: true,
          service: 'monvra-api',
          persistence: 'up',
        });
      }
      if (url === '/api/auth/get-session') {
        return jsonResponse({
          user: { email: 'owner@example.com', twoFactorEnabled: true },
          session: { id: 'session-1', twoFactorVerified: true },
        });
      }
      if (url === '/api/sessions') {
        return jsonResponse({ sessions: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({
          name: 'Owner',
          locale: 'en',
          timeZone: 'Asia/Colombo',
          primaryCurrency: 'LKR',
        });
      }
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [
            { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
            { code: 'USD', name: 'US Dollar', minorUnit: 2 },
          ],
        });
      }
      if (url === '/api/fx/rates') {
        return jsonResponse({ rates: [] });
      }
      if (url === '/api/workspaces') {
        return jsonResponse({
          workspaces: [
            {
              id: 'personal-user-1',
              kind: 'personal',
              name: 'Personal',
              role: 'owner',
              revision: 1,
            },
          ],
        });
      }
      if (url === '/api/developer-platform/keys') {
        return jsonResponse({ keys: [] });
      }
      if (url === '/api/developer-platform/webhooks') {
        return jsonResponse({ webhooks: [] });
      }
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      if (url === '/api/ledger/categories') {
        return jsonResponse({ categories: [] });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/budget/periods') {
        return jsonResponse({ periods: [] });
      }
      if (url === '/api/budget/envelopes') {
        return jsonResponse({ envelopes: [] });
      }
      if (url === '/api/budget/tags') {
        return jsonResponse({ tags: [] });
      }
      if (url === '/api/planning/bills') {
        return jsonResponse({ bills: [] });
      }
      if (url === '/api/planning/goals') {
        return jsonResponse({ goals: [] });
      }
      if (url === '/api/planning/loans') {
        return jsonResponse({ loans: [] });
      }
      if (url === '/api/planning/reminders') {
        return jsonResponse({ reminders: [] });
      }
      if (url === '/api/planning/cash-flow') {
        return jsonResponse({
          startingSpendableMinor: 0,
          cardLiabilityMinor: 0,
          months: [],
        });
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
      if (url === '/api/investments/portfolios') {
        return jsonResponse({ portfolios: [] });
      }
      if (url === '/api/investments/securities') {
        return jsonResponse({ securities: [] });
      }
      if (url === '/api/investments/benchmarks') {
        return jsonResponse({ benchmarks: [] });
      }
      if (url === '/api/business/profiles') {
        return jsonResponse({ profiles: [] });
      }
      if (url === '/api/intelligence/merchants') {
        return jsonResponse({ merchants: [] });
      }
      if (url === '/api/intelligence/rules') {
        return jsonResponse({ rules: [] });
      }
      if (url === '/api/intelligence/suggestions') {
        return jsonResponse({ suggestions: [] });
      }
      if (url === '/api/intelligence/health-score') {
        return jsonResponse({
          status: 'unavailable',
          scoreBasisPoints: null,
          factors: [],
        });
      }
      if (url === '/api/intelligence/insights') {
        return jsonResponse({ insights: [] });
      }
      if (url.startsWith('/api/reports/dashboard'))
        return mockReportDashboard(url);
      if (url.startsWith('/api/reports/overview')) {
        return jsonResponse({
          currency: 'LKR',
          fromOn: '2026-12-01',
          toOn: '2026-12-31',
          incomeMinor: 0,
          expenseMinor: 0,
          netMinor: 0,
          categories: [],
          uncategorisedMinor: 0,
          heatmap: [],
          comparison: {
            currentMinor: 0,
            previousMinor: 0,
            deltaMinor: 0,
            previousFromOn: '2026-10-31',
            previousToOn: '2026-11-30',
          },
          empty: true,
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
      return jsonResponse({}, false);
    }),
  );

  render(<App />);

  expect(
    await screen.findByRole('heading', { name: 'Foundation' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Accounts' }),
  ).toBeInTheDocument();
  expect(screen.getAllByText(/no accounts yet/i).length).toBeGreaterThan(0);
  expect(
    await screen.findByRole('heading', { name: 'Transactions' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no transactions yet/i)).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Reconciliation' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Rate book' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Convert' })).toBeInTheDocument();
  expect(screen.getByText(/no rates recorded yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Imports' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Budgets' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Planning' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Investments' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Business' })).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Intelligence' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Budgets' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no budget periods yet/i)).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Planning' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no bills, goals, or loans yet/i),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Investments' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no portfolios or securities yet/i),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Business' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no businesses, clients, or invoices yet/i),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Intelligence' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no merchants, rules, or suggestions yet/i),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Household' })).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Household' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Developer-platform' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Developer-platform' }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Household — unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Imports — unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Budgets — unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Planning — unavailable/)).not.toBeInTheDocument();
  expect(await screen.findByText(/API healthy/)).toBeInTheDocument();
});
