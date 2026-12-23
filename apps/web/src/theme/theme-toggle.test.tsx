import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { ThemeProvider } from './theme-provider';
import { ThemeToggle } from './theme-toggle';

test('theme toggle switches between light and dark tokens', async () => {
  const user = userEvent.setup();
  render(
    <ThemeProvider defaultTheme="light">
      <ThemeToggle />
    </ThemeProvider>,
  );

  expect(document.documentElement.classList.contains('dark')).toBe(false);

  await user.click(
    screen.getByRole('button', { name: 'Switch to dark theme' }),
  );

  expect(document.documentElement.classList.contains('dark')).toBe(true);
  expect(
    screen.getByRole('button', { name: 'Switch to light theme' }),
  ).toBeInTheDocument();
});
