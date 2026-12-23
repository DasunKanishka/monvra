import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { RecoveryNotice } from './recovery-notice';

afterEach(() => {
  cleanup();
});

test('states the email limitation without claiming a message was sent', () => {
  render(<RecoveryNotice />);

  expect(
    screen.getByRole('heading', { name: 'Account recovery' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /email reset is unavailable until a sending domain is authorised/i,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/authenticated password change/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/email (was )?sent/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/check your inbox/i)).not.toBeInTheDocument();
});
