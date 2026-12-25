import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { DeveloperPlatformPanel } from './developer-platform-panel';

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

test('empty key and webhook lists stay honest and docs stay linked', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/developer-platform/keys') {
        return jsonResponse({ keys: [] });
      }
      if (url === '/api/developer-platform/webhooks') {
        return jsonResponse({ webhooks: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<DeveloperPlatformPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Developer-platform' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/No API keys yet/)).toBeInTheDocument();
  expect(screen.getByText(/No webhooks yet/)).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Versioned API docs' }),
  ).toHaveAttribute('href', '/api/v1/openapi.json');
  expect(screen.queryByText(/^mvk_/)).not.toBeInTheDocument();
});

test('creating a key copies the plaintext once', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/developer-platform/keys' && init?.method === 'POST') {
      return jsonResponse({
        id: 'key-1',
        name: 'Reports',
        prefix: 'mvk_abcd1234',
        scope: 'ledger:read',
        token: 'mvk_abcd1234ffff',
        revokedAt: null,
      });
    }
    if (url === '/api/developer-platform/keys') {
      return jsonResponse({
        keys: fetchMock.mock.calls.some(
          (call) =>
            String(call[0]) === '/api/developer-platform/keys' &&
            (call[1] as RequestInit | undefined)?.method === 'POST',
        )
          ? [
              {
                id: 'key-1',
                name: 'Reports',
                prefix: 'mvk_abcd1234',
                scope: 'ledger:read',
                revokedAt: null,
              },
            ]
          : [],
      });
    }
    if (url === '/api/developer-platform/webhooks') {
      return jsonResponse({ webhooks: [] });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<DeveloperPlatformPanel />);
  await screen.findByText(/No API keys yet/);
  await user.type(screen.getByLabelText('Key name'), 'Reports');
  await user.click(screen.getByRole('button', { name: 'Create API key' }));

  expect(await screen.findByText(/Copy this API key now/)).toBeInTheDocument();
  expect(screen.getByText(/mvk_abcd1234ffff/)).toBeInTheDocument();
  await waitFor(() => {
    expect(
      screen.getByText(/Reports · mvk_abcd1234 · ledger:read/),
    ).toBeInTheDocument();
  });
  expect(screen.queryByText(/mvk_abcd1234ffff/)).toBeInTheDocument();
});

test('revoking a key keeps the prefix listed as revoked', async () => {
  const user = userEvent.setup();
  let revoked = false;
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (
      url === '/api/developer-platform/keys/key-1/revoke' &&
      init?.method === 'POST'
    ) {
      revoked = true;
      return jsonResponse({ id: 'key-1', revoked: true });
    }
    if (url === '/api/developer-platform/keys') {
      return jsonResponse({
        keys: [
          {
            id: 'key-1',
            name: 'Reports',
            prefix: 'mvk_abcd1234',
            scope: 'ledger:read',
            revokedAt: revoked ? '2026-12-25T00:00:00.000Z' : null,
          },
        ],
      });
    }
    if (url === '/api/developer-platform/webhooks') {
      return jsonResponse({ webhooks: [] });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<DeveloperPlatformPanel />);
  expect(
    await screen.findByText(/Reports · mvk_abcd1234 · ledger:read/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Revoke' }));
  expect(
    await screen.findByText(/Reports · mvk_abcd1234 · ledger:read · revoked/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Revoke' }),
  ).not.toBeInTheDocument();
});

test('registering a webhook copies the signing secret once', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/developer-platform/webhooks' && init?.method === 'POST') {
      return jsonResponse({
        id: 'hook-1',
        url: 'https://example.com/hook',
        eventTypes: ['transaction.posted', 'transaction.reversed'],
        signingSecret: 'hook-secret-once',
        disabledAt: null,
      });
    }
    if (url === '/api/developer-platform/keys') {
      return jsonResponse({ keys: [] });
    }
    if (url === '/api/developer-platform/webhooks') {
      return jsonResponse({
        webhooks: fetchMock.mock.calls.some(
          (call) =>
            String(call[0]) === '/api/developer-platform/webhooks' &&
            (call[1] as RequestInit | undefined)?.method === 'POST',
        )
          ? [
              {
                id: 'hook-1',
                url: 'https://example.com/hook',
                eventTypes: ['transaction.posted', 'transaction.reversed'],
                disabledAt: null,
              },
            ]
          : [],
      });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<DeveloperPlatformPanel />);
  await screen.findByText(/No webhooks yet/);
  await user.type(
    screen.getByLabelText('Webhook URL'),
    'https://example.com/hook',
  );
  await user.click(screen.getByRole('button', { name: 'Register webhook' }));

  expect(
    await screen.findByText(/Copy this signing secret now/),
  ).toBeInTheDocument();
  expect(screen.getByText(/hook-secret-once/)).toBeInTheDocument();
  await waitFor(() => {
    expect(screen.getByText('https://example.com/hook')).toBeInTheDocument();
  });
});
