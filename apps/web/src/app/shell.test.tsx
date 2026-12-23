import { render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from './app';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('shell shows honest unavailable states and no fake finance figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        service: 'monvra-api',
        persistence: 'up',
      }),
    }),
  );

  render(<App />);

  expect(
    await screen.findByRole('heading', { name: 'Foundation' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('navigation', { name: 'Primary' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Skip to content' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/ledger is not available yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/balance/i)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Source code' })).toBeInTheDocument();
  expect(await screen.findByText(/API healthy/)).toBeInTheDocument();
});
