import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { RegisterForm } from './register-form';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('submits name, email, and password and then requires authenticator enrollment', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      user: { email: 'owner@example.com' },
      token: 'should-not-be-stored',
    }),
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<RegisterForm />);

  await user.type(screen.getByLabelText('Name'), 'Owner');
  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/sign-up/email',
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'Authenticator enrollment required',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Foundation' }),
  ).not.toBeInTheDocument();
  expect(window.localStorage.getItem('token')).toBeNull();
  expect(JSON.stringify(window.localStorage)).not.toContain(
    'should-not-be-stored',
  );
});

test('shows validation errors and does not call the API for a short password', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  render(<RegisterForm />);

  await user.type(screen.getByLabelText('Name'), 'Owner');
  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'short');
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Password must be at least 12 characters.',
  );
  expect(fetchMock).not.toHaveBeenCalledWith(
    '/api/auth/sign-up/email',
    expect.anything(),
  );
  expect(
    screen.queryByRole('heading', {
      name: 'Authenticator enrollment required',
    }),
  ).not.toBeInTheDocument();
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

  render(<RegisterForm />);

  expect(
    await screen.findByText(
      /bot check is not configured. registration is still rate-limited/i,
    ),
  ).toBeInTheDocument();
});

test('shows an API error without claiming success', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({
        message: 'User already exists.',
      }),
    }),
  );

  render(<RegisterForm />);

  await user.type(screen.getByLabelText('Name'), 'Owner');
  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not create the account. Check the details and try again.',
  );
  expect(
    screen.queryByRole('heading', {
      name: 'Authenticator enrollment required',
    }),
  ).not.toBeInTheDocument();
});

test.each([true, false])(
  'explains private pilot registration when available is %s',
  async (registrationAvailable) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/access-policy') {
          return {
            ok: true,
            json: async () => ({ privatePilot: true, registrationAvailable }),
          };
        }
        return { ok: false, json: async () => ({}) };
      }),
    );
    render(<RegisterForm onRegistered={vi.fn()} />);
    expect(await screen.findByText(/private pilot/i)).toBeInTheDocument();
    const email = screen.queryByLabelText(/email/i);
    if (registrationAvailable) expect(email).toBeInTheDocument();
    else expect(email).not.toBeInTheDocument();
  },
);
