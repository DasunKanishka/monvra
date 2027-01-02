import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Icon, iconNames } from './icon';

afterEach(cleanup);

test.each(iconNames)('%s draws in the current text colour', (name) => {
  const { container } = render(<Icon name={name} />);

  const svg = container.querySelector('svg');
  expect(svg).toHaveAttribute('stroke', 'currentColor');
  expect(svg?.childElementCount).toBeGreaterThan(0);
});

test('an icon without a label is hidden from assistive technology', () => {
  const { container } = render(<Icon name="close" />);

  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.queryByRole('img')).toBeNull();
});

test('a labelled icon is an image with that name', () => {
  render(<Icon name="sync" label="Syncing" />);

  const icon = screen.getByRole('img', { name: 'Syncing' });
  expect(icon).not.toHaveAttribute('aria-hidden');
});
