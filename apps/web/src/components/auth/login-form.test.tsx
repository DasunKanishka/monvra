import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { LoginForm } from './login-form';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('signs in with email and password and does not store a session token', async () => {
  const user = userEvent.setup();
  const onSignedIn = vi.fn();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      user: { email: 'owner@example.com', twoFactorEnabled: true },
      token: 'should-not-be-stored',
    }),
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<LoginForm onSignedIn={onSignedIn} />);

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/sign-in/email',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
  expect(onSignedIn).toHaveBeenCalledOnce();
  expect(window.localStorage.getItem('token')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Sign in with a passkey' }),
  ).toBeInTheDocument();
  expect(JSON.stringify(window.localStorage)).not.toContain(
    'should-not-be-stored',
  );
});

test('shows a generic error when sign-in fails', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ message: 'Invalid email or password' }),
    }),
  );

  render(<LoginForm />);

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not sign in. Check the details and try again.',
  );
});
