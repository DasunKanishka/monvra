import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { SourceOffer } from './source-offer';

const commit = '0123456789abcdef0123456789abcdef01234567';

afterEach(() => {
  cleanup();
});

test('links to the source location this copy was built with', () => {
  render(
    <SourceOffer
      source={{
        url: 'https://git.example.com/fork/monvra',
        commit: null,
        modified: false,
      }}
    />,
  );

  expect(screen.getByRole('link', { name: 'Source code' })).toHaveAttribute(
    'href',
    'https://git.example.com/fork/monvra',
  );
  expect(screen.queryByText(/version/i)).not.toBeInTheDocument();
});

test('shows which commit is running', () => {
  render(
    <SourceOffer
      source={{
        url: `https://git.example.com/fork/monvra/tree/${commit}`,
        commit,
        modified: false,
      }}
    />,
  );

  expect(screen.getByText('0123456789ab')).toBeInTheDocument();
  expect(screen.queryByText(/local changes/i)).not.toBeInTheDocument();
});

test('says so when the running copy differs from the commit', () => {
  render(
    <SourceOffer
      source={{
        url: 'https://git.example.com/fork/monvra',
        commit,
        modified: true,
      }}
    />,
  );

  expect(screen.getByText(/with local changes/i)).toBeInTheDocument();
});

test('links to the notices for the third-party software it includes', () => {
  render(<SourceOffer />);

  expect(
    screen.getByRole('link', { name: 'Third-party notices' }),
  ).toHaveAttribute('href', '/third-party-notices.txt');
});

test('renders without build settings', () => {
  render(<SourceOffer />);

  expect(screen.getByRole('link', { name: 'Source code' })).toHaveAttribute(
    'href',
    'https://github.com/DasunKanishka/monvra',
  );
});
