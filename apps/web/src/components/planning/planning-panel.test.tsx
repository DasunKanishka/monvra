import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { PlanningPanel } from './planning-panel';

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

test('empty books show the planning surface without invented figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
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
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<PlanningPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Planning' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/no bills, goals, or loans yet/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('creates a monthly bill and shows the unpaid occurrence and a due reminder', async () => {
  const user = userEvent.setup();
  const bills: Array<{
    id: string;
    name: string;
    expectedAmountMinor: number;
    currency: string;
    cadence: string;
    nextDueOn: string;
    occurrences: Array<{
      id: string;
      dueOn: string;
      status: string;
      expectedAmountMinor: number;
    }>;
  }> = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/planning/bills' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          name: string;
          expectedAmountMinor: number;
          nextDueOn: string;
        };
        const bill = {
          id: 'bill-1',
          name: body.name,
          expectedAmountMinor: body.expectedAmountMinor,
          currency: 'LKR',
          cadence: 'monthly',
          nextDueOn: body.nextDueOn,
          occurrences: [
            {
              id: 'occ-1',
              dueOn: body.nextDueOn,
              status: 'unpaid',
              expectedAmountMinor: body.expectedAmountMinor,
            },
          ],
        };
        bills.push(bill);
        return jsonResponse(bill);
      }
      if (url === '/api/planning/bills') {
        return jsonResponse({ bills });
      }
      if (url === '/api/planning/goals') {
        return jsonResponse({ goals: [] });
      }
      if (url === '/api/planning/loans') {
        return jsonResponse({ loans: [] });
      }
      if (url === '/api/planning/reminders') {
        return jsonResponse({
          reminders:
            bills.length === 0
              ? []
              : [
                  {
                    kind: 'due_soon',
                    source: 'bill',
                    dueOn: bills[0]!.nextDueOn,
                  },
                ],
        });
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
          unpaidBillsMinor: bills[0]?.expectedAmountMinor ?? 0,
          loanPaymentsDueMinor: 0,
          goalContributionsMinor: 0,
          coveredByEnvelopeMinor: 0,
          planningCommitmentsMinor: bills[0]?.expectedAmountMinor ?? 0,
          planningPending: false,
          safeToSpendMinor: -(bills[0]?.expectedAmountMinor ?? 0),
        });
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

  render(<PlanningPanel />);
  expect(
    await screen.findByRole('heading', { name: 'Planning' }),
  ).toBeInTheDocument();

  await user.type(screen.getByLabelText('Bill name'), 'Internet');
  await user.type(screen.getByLabelText('Bill amount'), '50.00');
  await user.type(screen.getByLabelText('Bill next due'), '2026-12-24');
  await user.click(screen.getByRole('button', { name: 'Create bill' }));

  expect(await screen.findByText(/Internet/)).toBeInTheDocument();
  expect(screen.getByText(/2026-12-24 · unpaid/)).toBeInTheDocument();
  expect(screen.getByText(/due soon/i)).toBeInTheDocument();
});

test('shows goal progress, loan remaining principal, cash-flow columns, and full safe-to-spend terms', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/planning/bills') {
        return jsonResponse({ bills: [] });
      }
      if (url === '/api/planning/goals') {
        return jsonResponse({
          goals: [
            {
              id: 'goal-1',
              name: 'Emergency',
              targetAmountMinor: 100000,
              plannedContributionMinor: 10000,
              progressMinor: 4000,
              remainingMinor: 96000,
              currency: 'LKR',
            },
          ],
        });
      }
      if (url === '/api/planning/loans') {
        return jsonResponse({
          loans: [
            {
              id: 'loan-1',
              name: 'Scooter',
              remainingPrincipalMinor: 71000,
              paymentMinor: 30000,
              currency: 'LKR',
              schedule: [],
            },
          ],
        });
      }
      if (url === '/api/planning/reminders') {
        return jsonResponse({ reminders: [] });
      }
      if (url === '/api/planning/cash-flow') {
        return jsonResponse({
          startingSpendableMinor: 100000,
          cardLiabilityMinor: 15000,
          months: [
            {
              month: '2026-12',
              actualStartMinor: 100000,
              projectedEndMinor: 92000,
            },
          ],
        });
      }
      if (url === '/api/planning/safe-to-spend') {
        return jsonResponse({
          unallocatedMinor: 20000,
          reservedMinor: 8000,
          unpaidBillsMinor: 5000,
          loanPaymentsDueMinor: 3000,
          goalContributionsMinor: 2000,
          coveredByEnvelopeMinor: 1000,
          planningCommitmentsMinor: 9000,
          planningPending: false,
          safeToSpendMinor: 19000,
        });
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

  render(<PlanningPanel />);

  expect(await screen.findByText(/Emergency/)).toBeInTheDocument();
  expect(screen.getByText(/progress 40.00 LKR/i)).toBeInTheDocument();
  expect(screen.getByText(/Scooter/)).toBeInTheDocument();
  expect(screen.getByText(/remaining 710.00 LKR/i)).toBeInTheDocument();
  expect(screen.getAllByText(/actual 1000.00 LKR/i).length).toBeGreaterThan(0);
  expect(screen.getByText(/projected 920.00 LKR/i)).toBeInTheDocument();
  expect(screen.getByText(/card liability 150.00 LKR/i)).toBeInTheDocument();
  expect(screen.getByText(/unpaid bills 50.00 LKR/i)).toBeInTheDocument();
  expect(screen.getByText(/safe to spend 190.00 LKR/i)).toBeInTheDocument();
  expect(screen.queryByText(/Reports/)).not.toBeInTheDocument();
});

function stubPlanningFetch(options?: {
  candidates?: Array<{
    id: string;
    name: string;
    cadence: string;
    amountMinor: number;
    currency: string;
  }>;
  bills?: Array<{
    id: string;
    name: string;
    expectedAmountMinor: number;
    currency: string;
    cadence: string;
    nextDueOn: string;
    occurrences: Array<{
      id: string;
      dueOn: string;
      status: string;
      expectedAmountMinor: number;
    }>;
  }>;
}) {
  const bills = options?.bills ?? [];
  let candidates = options?.candidates ?? [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/planning/recurrence' && !init?.method) {
        return jsonResponse({ candidates });
      }
      if (
        url === '/api/planning/recurrence/accept' &&
        init?.method === 'POST'
      ) {
        const candidate = candidates[0];
        if (candidate) {
          bills.push({
            id: 'bill-detected',
            name: candidate.name,
            expectedAmountMinor: candidate.amountMinor,
            currency: candidate.currency,
            cadence: candidate.cadence,
            nextDueOn: '2026-04-10',
            occurrences: [
              {
                id: 'occ-detected',
                dueOn: '2026-04-10',
                status: 'unpaid',
                expectedAmountMinor: candidate.amountMinor,
              },
            ],
          });
        }
        candidates = [];
        return jsonResponse(bills[0]);
      }
      if (
        url === '/api/planning/recurrence/dismiss' &&
        init?.method === 'POST'
      ) {
        candidates = [];
        return jsonResponse({ ok: true });
      }
      if (url === '/api/planning/bills') {
        return jsonResponse({ bills });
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
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (url === '/api/preferences') {
        return jsonResponse({ primaryCurrency: 'LKR' });
      }
      return jsonResponse({}, false);
    }),
  );
}

test('runs detection and shows an honest empty candidate state', async () => {
  const user = userEvent.setup();
  stubPlanningFetch();
  render(<PlanningPanel />);
  expect(
    await screen.findByRole('heading', { name: 'Planning' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Run detection' }));
  expect(
    await screen.findByText(/no recurring candidates yet/i),
  ).toBeInTheDocument();
});

test('accepts a detected candidate and shows the created bill', async () => {
  const user = userEvent.setup();
  stubPlanningFetch({
    candidates: [
      {
        id: 'payee:dialog:LKR:250000:monthly',
        name: 'Dialog',
        cadence: 'monthly',
        amountMinor: 250000,
        currency: 'LKR',
      },
    ],
  });
  render(<PlanningPanel />);
  expect(
    await screen.findByRole('heading', { name: 'Planning' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Run detection' }));
  expect(
    await screen.findByText(/Dialog · 2500.00 LKR · monthly/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Accept candidate' }));
  expect(
    await screen.findByText(/Dialog · 2500.00 LKR · monthly/),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Bill name')).toBeInTheDocument();
});

test('dismisses a detected candidate', async () => {
  const user = userEvent.setup();
  stubPlanningFetch({
    candidates: [
      {
        id: 'payee:dialog:LKR:250000:monthly',
        name: 'Dialog',
        cadence: 'monthly',
        amountMinor: 250000,
        currency: 'LKR',
      },
    ],
  });
  render(<PlanningPanel />);
  await screen.findByRole('heading', { name: 'Planning' });
  await user.click(screen.getByRole('button', { name: 'Run detection' }));
  expect(
    await screen.findByRole('button', { name: 'Dismiss candidate' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Dismiss candidate' }));
  expect(
    await screen.findByText(/no recurring candidates yet/i),
  ).toBeInTheDocument();
});

test('read-only planning can run detection and hides accept and dismiss', async () => {
  const user = userEvent.setup();
  stubPlanningFetch({
    candidates: [
      {
        id: 'payee:dialog:LKR:250000:monthly',
        name: 'Dialog',
        cadence: 'monthly',
        amountMinor: 250000,
        currency: 'LKR',
      },
    ],
  });
  render(<PlanningPanel readOnly />);
  await screen.findByRole('heading', { name: 'Planning' });
  await user.click(screen.getByRole('button', { name: 'Run detection' }));
  expect(
    await screen.findByText(/Dialog · 2500.00 LKR · monthly/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Accept candidate' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Dismiss candidate' }),
  ).not.toBeInTheDocument();
});
