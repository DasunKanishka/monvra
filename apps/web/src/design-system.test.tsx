import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { Button } from './components/ui/button';
import { EmptyState } from './components/ui/empty-state';
import { ErrorState } from './components/ui/error-state';
import { Input } from './components/ui/input';
import { LoadingState } from './components/ui/loading-state';

describe('design tokens', () => {
  test('define colour, type, spacing, radius, and elevation', () => {
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), 'index.css'),
      'utf8',
    );

    expect(css).toContain('--color-canvas');
    expect(css).toContain('--color-ink');
    expect(css).toContain('--color-brass');
    expect(css).toContain('--font-sans');
    expect(css).toContain('--font-serif');
    expect(css).toContain('--spacing-page');
    expect(css).toContain('--radius-control');
    expect(css).toContain('--shadow-none');
  });

  test('sets the mono face to a self-hosted Source Code Pro', () => {
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), 'index.css'),
      'utf8',
    );

    expect(css).toContain(
      "@import '@fontsource/source-code-pro/latin-400.css';",
    );
    expect(css).toMatch(/--font-mono:\s*'Source Code Pro',/);
    expect(css).not.toMatch(/https?:\/\//);
  });
});

describe('base controls', () => {
  test('renders an accessible button and labelled input', () => {
    render(
      <>
        <Button>Continue</Button>
        <Input id="workspace-name" label="Workspace name" />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    expect(screen.getByLabelText('Workspace name')).toBeInTheDocument();
  });

  test('renders loading, empty, and error states', () => {
    const { rerender } = render(<LoadingState label="Loading workspace" />);
    expect(
      screen.getByRole('status', { name: 'Loading workspace' }),
    ).toBeInTheDocument();

    rerender(
      <EmptyState
        title="No workspace yet"
        description="The financial workspace is not available in this foundation build."
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'No workspace yet' }),
    ).toBeInTheDocument();

    rerender(
      <ErrorState
        title="Health check failed"
        description="The API did not return a health payload."
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Health check failed');
  });
});
