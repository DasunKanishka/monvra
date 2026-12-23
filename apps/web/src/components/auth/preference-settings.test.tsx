import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { PreferenceSettings } from './preference-settings';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('shows default profile preferences from the API', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      if (String(input) === '/api/preferences') {
        return {
          ok: true,
          json: async () => ({
            name: 'Owner',
            locale: 'en',
            timeZone: 'Asia/Colombo',
            primaryCurrency: 'LKR',
          }),
        };
      }
      if (String(input) === '/api/currencies') {
        return {
          ok: true,
          json: async () => ({
            currencies: [
              { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
              { code: 'USD', name: 'US Dollar', minorUnit: 2 },
            ],
          }),
        };
      }
      return { ok: false, json: async () => ({}) };
    }),
  );

  render(<PreferenceSettings />);

  expect(await screen.findByDisplayValue('Owner')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Asia/Colombo')).toBeInTheDocument();
  expect(screen.getByLabelText('Primary currency')).toHaveValue('LKR');
  expect(screen.getByText(/international english/i)).toBeInTheDocument();
  expect(
    screen.getByText(/does not convert or invent amounts/i),
  ).toBeInTheDocument();
});

test('saves updated profile preferences without inventing amounts', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    if (String(input) === '/api/preferences' && init?.method === 'POST') {
      return {
        ok: true,
        json: async () => ({
          name: 'Ledger Owner',
          locale: 'en',
          timeZone: 'Asia/Colombo',
          primaryCurrency: 'USD',
        }),
      };
    }
    if (String(input) === '/api/preferences') {
      return {
        ok: true,
        json: async () => ({
          name: 'Owner',
          locale: 'en',
          timeZone: 'Asia/Colombo',
          primaryCurrency: 'LKR',
        }),
      };
    }
    if (String(input) === '/api/currencies') {
      return {
        ok: true,
        json: async () => ({
          currencies: [
            { code: 'LKR', name: 'Sri Lanka Rupee', minorUnit: 2 },
            { code: 'USD', name: 'US Dollar', minorUnit: 2 },
          ],
        }),
      };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<PreferenceSettings />);

  const name = await screen.findByLabelText('Display name');
  await user.clear(name);
  await user.type(name, 'Ledger Owner');
  const currency = screen.getByLabelText('Primary currency');
  await user.selectOptions(currency, 'USD');
  await user.click(screen.getByRole('button', { name: 'Save preferences' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/preferences',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/USD\s*\d/i)).not.toBeInTheDocument();
});
