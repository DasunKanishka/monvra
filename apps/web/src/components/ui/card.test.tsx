import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { Card, CardButton, CardLink } from './card';

afterEach(cleanup);

test('an outlined card is a flat bordered panel without a footer', () => {
  render(<Card>Summary</Card>);

  expect(screen.getByRole('article')).toHaveClass(
    'border-outline-variant',
    'bg-surface',
  );
  expect(screen.getByRole('article').childElementCount).toBe(0);
});

test('an action card shows its actions after its content', () => {
  render(<Card actions={<button type="button">Review</button>}>Pending</Card>);

  const card = screen.getByRole('article');
  expect(card.lastElementChild).toContainElement(
    screen.getByRole('button', { name: 'Review' }),
  );
  expect(card.lastElementChild).toHaveClass('border-t');
});

test('an interactive card that navigates is a link', () => {
  render(<CardLink href="#reports">Reports</CardLink>);

  expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute(
    'href',
    '#reports',
  );
});

test('an interactive card that acts is a button usable from the keyboard', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(<CardButton onClick={onClick}>Run scenario</CardButton>);

  const card = screen.getByRole('button', { name: 'Run scenario' });
  expect(card.tagName).toBe('BUTTON');
  expect(card).toHaveAttribute('type', 'button');
  await user.tab();
  expect(card).toHaveFocus();
  await user.keyboard('{Enter} ');
  expect(onClick).toHaveBeenCalledTimes(2);
});
