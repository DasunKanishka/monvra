import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { RateBook } from './rate-book';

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

test('shows an empty rate book without inventing rates', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/fx/rates') {
        return jsonResponse({ rates: [] });
      }
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [
            { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
            { code: 'USD', name: 'US Dollar', minorUnit: 2 },
          ],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<RateBook />);

  expect(
    await screen.findByRole('heading', { name: 'Rate book' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no rates recorded yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/305/)).not.toBeInTheDocument();
});

test('saves a manual rate and lists pair, source, and effective date', async () => {
  const user = userEvent.setup();
  const rates: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse({
          currencies: [
            { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
            { code: 'USD', name: 'US Dollar', minorUnit: 2 },
          ],
        });
      }
      if (url === '/api/fx/rates' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, string>;
        const created = {
          id: 'rate-1',
          baseCurrency: body.baseCurrency,
          quoteCurrency: body.quoteCurrency,
          numerator: 1221,
          denominator: 4,
          source: 'manual',
          effectiveOn: body.effectiveOn,
          recordedAt: '2026-12-20T00:00:00.000Z',
        };
        rates.unshift(created);
        return jsonResponse(created);
      }
      if (url === '/api/fx/rates') {
        return jsonResponse({ rates });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<RateBook />);
  expect(await screen.findByLabelText('Base currency')).toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Base currency'), 'USD');
  await user.selectOptions(screen.getByLabelText('Quote currency'), 'LKR');
  await user.type(screen.getByLabelText('Rate'), '305.25');
  await user.type(screen.getByLabelText('Effective date'), '2026-12-20');
  await user.click(screen.getByRole('button', { name: 'Save rate' }));

  expect(await screen.findByText(/USD\/LKR/)).toBeInTheDocument();
  expect(screen.getByText(/305.25/)).toBeInTheDocument();
  expect(screen.getByText(/manual/i)).toBeInTheDocument();
  expect(screen.getByText(/2026-12-20/)).toBeInTheDocument();
});
