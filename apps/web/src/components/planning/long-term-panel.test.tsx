import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { LongTermPanel } from './long-term-panel';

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

const snapshot = {
  scenario: {
    id: 'sc-1',
    name: 'House',
    kind: 'goal',
    runCurrency: 'LKR',
    targetAmountMinor: 50_000,
    targetOn: '2027-12-26',
    retirementOn: null,
    retirementSpendingMinor: null,
    retirementIncomeMinor: null,
    planUntilOn: null,
    monthlyIncomeOverrideMinor: 20_000,
    monthlySpendingOverrideMinor: 10_000,
    returnBps: 0,
    volatilityBps: 0,
    inflationBps: 0,
    seed: 42,
  },
  todayOn: '2026-12-26',
  endOn: '2027-12-26',
  pathCount: 1000,
  startPotMinor: 80_000,
  unvaluedHoldings: [{ id: 'hold-2', name: 'Unpriced' }],
  monthlyIncomeMinor: 20_000,
  monthlySpendingMinor: 10_000,
  retirementIncomeMinor: 0,
  debts: [],
  categorySpend: [{ name: 'Food', amountMinor: 60_000 }],
  historicalPoints: [],
  journal: null,
};

test('empty books show an honest empty long-term state', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/planning/scenarios') {
        return jsonResponse({ scenarios: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<LongTermPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Long-term scenarios' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no long-term scenarios yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('saves a goal scenario, runs the browser simulation, and shows percentiles', async () => {
  const user = userEvent.setup();
  const scenarios: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/planning/scenarios' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        const saved = { id: 'sc-1', ...body, seed: body.seed ?? 42 };
        scenarios.push(saved);
        return jsonResponse(saved);
      }
      if (url === '/api/planning/scenarios') {
        return jsonResponse({ scenarios });
      }
      if (url === '/api/planning/scenarios/sc-1/snapshot') {
        return jsonResponse(snapshot);
      }
      return jsonResponse({}, false);
    }),
  );

  render(<LongTermPanel />);
  expect(
    await screen.findByRole('heading', { name: 'Long-term scenarios' }),
  ).toBeInTheDocument();

  await user.type(screen.getByLabelText('Scenario name'), 'House');
  await user.type(screen.getByLabelText('Goal target amount'), '500.00');
  await user.type(screen.getByLabelText('Goal target date'), '2027-12-26');
  await user.type(screen.getByLabelText('Expected annual return bps'), '0');
  await user.type(screen.getByLabelText('Annual volatility bps'), '0');
  await user.type(screen.getByLabelText('Annual inflation bps'), '0');
  await user.type(screen.getByLabelText('Monthly income override'), '200.00');
  await user.type(screen.getByLabelText('Monthly spending override'), '100.00');
  await user.type(screen.getByLabelText('Scenario seed'), '42');
  await user.click(screen.getByRole('button', { name: 'Save scenario' }));

  expect(await screen.findByText(/House · goal · seed 42/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Run House' }));

  expect(
    await screen.findByText(/10th percentile 2000.00 LKR/i),
  ).toBeInTheDocument();
  expect(screen.getByText(/50th percentile 2000.00 LKR/i)).toBeInTheDocument();
  expect(screen.getByText(/90th percentile 2000.00 LKR/i)).toBeInTheDocument();
  expect(
    screen.getByText(
      'Results are a simulation, not a guarantee and not advice.',
    ),
  ).toBeInTheDocument();
  expect(screen.getByText(/Unpriced/)).toBeInTheDocument();
  expect(screen.getByText(/calculated suggestion/i)).toBeInTheDocument();
});

test('labels historical fill as past performance and allows overwrite', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/planning/scenarios') {
        return jsonResponse({
          scenarios: [snapshot.scenario],
        });
      }
      if (url === '/api/planning/scenarios/sc-1/snapshot') {
        return jsonResponse({
          ...snapshot,
          historicalPoints: [
            { on: '2026-09-01', valueMinor: 100_000 },
            { on: '2026-10-01', valueMinor: 101_000 },
            { on: '2026-11-01', valueMinor: 99_000 },
            { on: '2026-12-01', valueMinor: 102_000 },
          ],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<LongTermPanel />);
  expect(await screen.findByText(/House · goal · seed 42/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Fill House history' }));
  expect(
    await screen.findByText(/past performance of recorded holdings/i),
  ).toBeInTheDocument();
  const returnInput = screen.getByLabelText('Expected annual return bps');
  await user.clear(returnInput);
  await user.type(returnInput, '400');
  expect(returnInput).toHaveValue('400');
});
