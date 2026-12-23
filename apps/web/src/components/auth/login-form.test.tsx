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

test('documents the missing bot check when Turnstile is not configured', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      if (String(input) === '/api/bot-protection') {
        return {
          ok: true,
          json: async () => ({ turnstileSiteKey: null }),
        };
      }
      return { ok: false, json: async () => ({}) };
    }),
  );

  render(<LoginForm />);

  expect(
    await screen.findByText(
      /bot check is not configured. sign-in is still rate-limited/i,
    ),
  ).toBeInTheDocument();
});

test('sends a Turnstile token when a site key is configured', async () => {
  const user = userEvent.setup();
  const onSignedIn = vi.fn();
  const fetchMock = vi.fn(async (input: RequestInfo) => {
    if (String(input) === '/api/bot-protection') {
      return {
        ok: true,
        json: async () => ({ turnstileSiteKey: '1x00000000000000000000AA' }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        user: { email: 'owner@example.com', twoFactorEnabled: true },
      }),
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('turnstile', {
    render: (
      _container: HTMLElement,
      options: { callback: (token: string) => void },
    ) => {
      options.callback('XXXX.DUMMY.TOKEN.XXXX');
      return 'widget-1';
    },
    remove: vi.fn(),
  });

  render(<LoginForm onSignedIn={onSignedIn} />);

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/sign-in/email',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      headers: expect.objectContaining({
        'x-captcha-response': 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    }),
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
