import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { TotpChallengeForm } from './totp-challenge';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('completes sign-in with a TOTP code and does not store it', async () => {
  const user = userEvent.setup();
  const onVerified = vi.fn();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ token: 'should-not-be-stored' }),
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<TotpChallengeForm onVerified={onVerified} />);

  await user.type(screen.getByLabelText('Authenticator code'), '123456');
  await user.click(screen.getByRole('button', { name: 'Verify code' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/two-factor/verify-totp',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
  expect(onVerified).toHaveBeenCalledOnce();
  expect(window.localStorage.getItem('token')).toBeNull();
});

test('completes sign-in with an unused backup code', async () => {
  const user = userEvent.setup();
  const onVerified = vi.fn();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ token: 'should-not-be-stored' }),
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<TotpChallengeForm onVerified={onVerified} />);

  await user.type(screen.getByLabelText('Backup code'), 'aaaa-bbbb');
  await user.click(screen.getByRole('button', { name: 'Use backup code' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/two-factor/verify-backup-code',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
  expect(onVerified).toHaveBeenCalledOnce();
});

test('shows a generic error when the authenticator code is rejected', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ message: 'Invalid code' }),
    }),
  );

  render(<TotpChallengeForm />);

  await user.type(screen.getByLabelText('Authenticator code'), '000000');
  await user.click(screen.getByRole('button', { name: 'Verify code' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not verify the authenticator code. Try again.',
  );
});
