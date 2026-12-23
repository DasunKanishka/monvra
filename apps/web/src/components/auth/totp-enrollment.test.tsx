import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { TotpEnrollmentForm } from './totp-enrollment';

vi.mock('./totp-qr', () => ({
  TotpQr: ({ uri }: { uri: string }) => (
    <img
      alt="Authenticator QR code"
      data-uri={uri}
      src="data:image/svg+xml,local"
    />
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('enrolls TOTP with a local QR, backup codes, and a verified code', async () => {
  const user = userEvent.setup();
  const onEnrolled = vi.fn();
  const fetchMock = vi.fn(async (input: RequestInfo) => {
    const url = String(input);
    if (url === '/api/auth/two-factor/enable') {
      return {
        ok: true,
        json: async () => ({
          totpURI:
            'otpauth://totp/Monvra:owner@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Monvra',
          backupCodes: ['aaaa-bbbb', 'cccc-dddd'],
        }),
      };
    }
    if (url === '/api/auth/two-factor/verify-totp') {
      return { ok: true, json: async () => ({ status: true }) };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<TotpEnrollmentForm onEnrolled={onEnrolled} />);

  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Start enrollment' }));

  const qr = await screen.findByRole('img', { name: 'Authenticator QR code' });
  expect(qr.getAttribute('src')).toMatch(/^data:/);
  expect(qr.getAttribute('src')).not.toMatch(/^https?:/);
  expect(screen.getByText('aaaa-bbbb')).toBeInTheDocument();
  expect(screen.getByText('cccc-dddd')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/two-factor/enable',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );

  expect(
    screen.getByRole('button', { name: 'Verify authenticator' }),
  ).toBeDisabled();
  await user.click(screen.getByLabelText('I have stored these backup codes'));
  await user.type(screen.getByLabelText('Authenticator code'), '123456');
  await user.click(
    screen.getByRole('button', { name: 'Verify authenticator' }),
  );

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/two-factor/verify-totp',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
  expect(onEnrolled).toHaveBeenCalledOnce();
  expect(window.localStorage.getItem('totpURI')).toBeNull();
});

test('does not claim enrollment succeeded when TOTP verification fails', async () => {
  const user = userEvent.setup();
  const onEnrolled = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/auth/two-factor/enable') {
        return {
          ok: true,
          json: async () => ({
            totpURI:
              'otpauth://totp/Monvra:owner@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Monvra',
            backupCodes: ['aaaa-bbbb'],
          }),
        };
      }
      return { ok: false, json: async () => ({ message: 'Invalid code' }) };
    }),
  );

  render(<TotpEnrollmentForm onEnrolled={onEnrolled} />);

  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Start enrollment' }));
  await user.click(
    await screen.findByLabelText('I have stored these backup codes'),
  );
  await user.type(screen.getByLabelText('Authenticator code'), '000000');
  await user.click(
    screen.getByRole('button', { name: 'Verify authenticator' }),
  );

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not verify the authenticator code. Try again.',
  );
  expect(onEnrolled).not.toHaveBeenCalled();
});
