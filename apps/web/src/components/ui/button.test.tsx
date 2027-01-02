import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { Button } from './button';

afterEach(cleanup);

test.each([
  ['primary', 'bg-primary', 'text-on-primary'],
  ['secondary', 'bg-surface', 'text-on-surface'],
  ['tertiary', 'bg-transparent', 'text-on-surface-variant'],
  ['success', 'bg-success', 'text-on-success'],
  ['warning', 'bg-warning-container', 'text-on-warning-container'],
  ['error', 'bg-error-container', 'text-on-error-container'],
  ['icon', 'bg-surface', 'text-on-surface'],
] as const)('the %s variant uses its design roles', (variant, fill, text) => {
  render(
    <Button variant={variant} aria-label="Run">
      Run
    </Button>,
  );

  expect(screen.getByRole('button', { name: 'Run' })).toHaveClass(
    fill,
    text,
    'text-label-lg',
    'min-h-11',
  );
});

test('the icon variant is at least 44px wide', () => {
  render(<Button variant="icon" aria-label="Close" />);

  expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('min-w-11');
});

test.each([
  ['default', 'primary'],
  ['outline', 'secondary'],
] as const)('%s is an alias of %s', (alias, variant) => {
  render(
    <>
      <Button variant={alias}>Alias</Button>
      <Button variant={variant}>Design name</Button>
    </>,
  );

  expect(screen.getByRole('button', { name: 'Alias' }).className).toBe(
    screen.getByRole('button', { name: 'Design name' }).className,
  );
});

test('is primary by default and shows an icon beside its label', () => {
  render(
    <Button>
      <svg aria-hidden="true" />
      Record entry
    </Button>,
  );

  const button = screen.getByRole('button', { name: 'Record entry' });
  expect(button).toHaveClass('bg-primary', 'gap-gutter-sm');
  expect(button).toHaveAttribute('type', 'button');
});

test('a disabled button cannot be pressed', async () => {
  const onClick = vi.fn();
  render(
    <Button disabled onClick={onClick}>
      Save
    </Button>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onClick).not.toHaveBeenCalled();
});
