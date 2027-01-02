import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Badge, BadgeDot } from './badge';

afterEach(cleanup);

test.each([
  ['numeric', 'bg-surface-container-high', 'text-on-surface'],
  ['success', 'bg-success-container', 'text-on-success-container'],
  ['warning', 'bg-warning-container', 'text-on-warning-container'],
  ['error', 'bg-error-container', 'text-on-error-container'],
] as const)('the %s badge uses its design roles', (variant, fill, text) => {
  render(<Badge variant={variant}>Label</Badge>);

  expect(screen.getByText('Label')).toHaveClass(fill, text, 'text-label-sm');
});

// `main` lets text break anywhere, which would split a word inside a badge.
test('a badge keeps its label on one line', () => {
  render(<Badge variant="success">Reconciled</Badge>);

  expect(screen.getByText('Reconciled')).toHaveClass('whitespace-nowrap');
});

test('a badge is not a live region', () => {
  render(<Badge variant="success">Reconciled</Badge>);

  expect(screen.queryByRole('status')).toBeNull();
});

test('the dot says what it means', () => {
  render(<BadgeDot label="New activity" />);

  expect(screen.getByRole('img', { name: 'New activity' })).toHaveClass(
    'bg-secondary',
    'rounded-full',
  );
});
