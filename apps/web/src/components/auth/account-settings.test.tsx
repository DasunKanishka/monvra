import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { AccountSettings } from './account-settings';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('lists sessions without tokens and can revoke another session', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/sessions') {
      return {
        ok: true,
        json: async () => ({
          sessions: [
            {
              id: 'session-current',
              userAgent: 'Current browser',
              current: true,
            },
            {
              id: 'session-other',
              userAgent: 'Other browser',
              current: false,
            },
          ],
        }),
      };
    }
    if (
      url === '/api/sessions/session-other/revoke' &&
      init?.method === 'POST'
    ) {
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<AccountSettings />);

  expect(await screen.findByText(/Current browser/)).toBeInTheDocument();
  expect(screen.getByText('Other browser')).toBeInTheDocument();
  expect(screen.queryByText(/session-token/i)).not.toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Revoke Other browser' }),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/sessions/session-other/revoke',
    expect.objectContaining({ method: 'POST', credentials: 'include' }),
  );
});

test('offers passkey registration after TOTP is complete', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/sessions') {
        return { ok: true, json: async () => ({ sessions: [] }) };
      }
      if (url === '/api/auth/passkey/list-user-passkeys') {
        return { ok: true, json: async () => [] };
      }
      return { ok: false, json: async () => ({}) };
    }),
  );

  render(<AccountSettings />);

  expect(
    await screen.findByRole('button', { name: 'Add a passkey' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/passkey does not replace the authenticator code/i),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/passkeys work on http:\/\/localhost/i),
  ).toBeInTheDocument();
});

test('changes password with the current password and can revoke other sessions', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo) => {
    const url = String(input);
    if (url === '/api/sessions') {
      return { ok: true, json: async () => ({ sessions: [] }) };
    }
    if (url === '/api/auth/change-password') {
      return { ok: true, json: async () => ({}) };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<AccountSettings />);

  await user.type(
    await screen.findByLabelText('Current password'),
    'old-password-12',
  );
  await user.type(screen.getByLabelText('New password'), 'new-password-12');
  await user.click(screen.getByLabelText('Revoke other sessions'));
  await user.click(screen.getByRole('button', { name: 'Change password' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/change-password',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
});
