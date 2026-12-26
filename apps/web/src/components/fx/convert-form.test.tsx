import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { ConvertForm } from './convert-form';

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
  currencies: [
    { code: 'AED', name: 'UAE Dirham', minorUnit: 2 },
    { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
    { code: 'USD', name: 'US Dollar', minorUnit: 2 },
  ],
};

test('defaults conversion currencies to USD and LKR after the catalogue loads', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      if (String(input) === '/api/currencies') {
        return jsonResponse(currencies);
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ConvertForm />);

  expect(await screen.findByLabelText('From currency')).toHaveValue('USD');
  expect(screen.getByLabelText('To currency')).toHaveValue('LKR');
});

test('converts an amount and shows original, converted, source, and date', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse(currencies);
      }
      if (url === '/api/fx/convert' && init?.method === 'POST') {
        return jsonResponse({
          original: { amountMinor: 1000, currency: 'USD' },
          converted: { amountMinor: 305250, currency: 'LKR' },
          source: 'manual',
          effectiveOn: '2026-12-20',
          rate: { numerator: 1221, denominator: 4 },
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ConvertForm />);
  expect(await screen.findByLabelText('Amount')).toBeInTheDocument();
  await user.clear(screen.getByLabelText('Amount'));
  await user.type(screen.getByLabelText('Amount'), '10.00');
  await user.selectOptions(screen.getByLabelText('From currency'), 'USD');
  await user.selectOptions(screen.getByLabelText('To currency'), 'LKR');
  await user.type(screen.getByLabelText('Effective date'), '2026-12-20');
  await user.click(screen.getByRole('button', { name: 'Convert' }));

  expect(await screen.findByText(/10.00 USD/)).toBeInTheDocument();
  expect(screen.getByText(/3052.50 LKR/)).toBeInTheDocument();
  expect(screen.getByText(/manual/i)).toBeInTheDocument();
  expect(screen.getByText(/2026-12-20/)).toBeInTheDocument();
});

test('shows an honest error when no rate exists', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/currencies') {
        return jsonResponse(currencies);
      }
      if (url === '/api/fx/convert') {
        return jsonResponse(
          {
            error: { code: 'missing_rate', message: 'No usable exchange rate' },
          },
          false,
        );
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ConvertForm />);
  expect(await screen.findByLabelText('Amount')).toBeInTheDocument();
  await user.type(screen.getByLabelText('Amount'), '10.00');
  await user.type(screen.getByLabelText('Effective date'), '2026-12-20');
  await user.click(screen.getByRole('button', { name: 'Convert' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    /no usable exchange rate/i,
  );
  expect(screen.queryByText(/3052.50/)).not.toBeInTheDocument();
});
