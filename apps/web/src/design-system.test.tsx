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
import { cn } from './lib/cn';

const css = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'index.css'),
  'utf8',
);

// Reads the hex colour tokens declared in the block that opens with `opening`.
function colours(opening: string): Record<string, string> {
  const start = css.indexOf(opening);
  if (start === -1) throw new Error(`${opening} is not in index.css`);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map(
      ([, name, value]) => [name, value],
    ),
  ) as Record<string, string>;
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

const light = colours('@theme {');
const dark = { ...light, ...colours('.dark {') };
const surfaces = [
  'canvas',
  'surface-container-low',
  'surface-container',
  'surface-container-high',
];
const filled = ['primary', 'secondary', 'success', 'warning', 'error'];

describe('design tokens', () => {
  test('define type, spacing, radius, and motion', () => {
    for (const token of [
      '--font-sans',
      '--font-serif',
      '--text-display-lg',
      '--text-label-sm',
      '--spacing-gutter-md',
      '--spacing-page',
      '--radius-control',
      '--ease-surface-enter',
    ]) {
      expect(css).toContain(token);
    }
  });

  test('sets the mono face to a self-hosted Source Code Pro', () => {
    expect(css).toContain(
      "@import '@fontsource/source-code-pro/latin-500.css';",
    );
    expect(css).toMatch(/--font-mono:\s*'Source Code Pro',/);
    expect(css).not.toMatch(/https?:\/\//);
  });

  test('keeps the earlier colour names as aliases of the design roles', () => {
    for (const [alias, role] of [
      ['surface', 'surface-container-low'],
      ['ink', 'on-surface'],
      ['ink-strong', 'on-surface'],
      ['muted', 'on-surface-variant'],
      ['line', 'outline-variant'],
    ]) {
      expect(css).toContain(`--color-${alias}: var(--color-${role});`);
    }
  });

  test.each([
    ['light', light],
    ['dark', dark],
  ])('meet WCAG AA contrast in the %s theme', (_theme, theme) => {
    const ratio = (foreground: string, background: string) => {
      const [a, b] = [theme[foreground], theme[background]];
      if (!a || !b) throw new Error(`Missing ${foreground} or ${background}`);
      return contrast(a, b);
    };
    const failures: string[] = [];
    const check = (foreground: string, background: string, least: number) => {
      const value = ratio(foreground, background);
      if (value < least) {
        failures.push(`${foreground} on ${background}: ${value.toFixed(2)}`);
      }
    };

    for (const surface of surfaces) {
      for (const text of [
        'on-surface',
        'on-surface-variant',
        'success',
        'warning',
        'error',
      ]) {
        check(text, surface, 4.5);
      }
      for (const control of ['outline', 'focus']) check(control, surface, 3);
    }
    for (const role of filled) {
      check(`on-${role}`, role, 4.5);
      check(`on-${role}-container`, `${role}-container`, 4.5);
    }
    expect(failures).toEqual([]);
  });

  test('a type size does not displace a text colour', () => {
    expect(cn('text-on-primary', 'text-label-lg')).toBe(
      'text-on-primary text-label-lg',
    );
    expect(cn('text-label-lg', 'text-label-md')).toBe('text-label-md');
  });

  test('a later spacing token replaces an earlier one', () => {
    expect(cn('px-gutter-md', 'px-gutter-sm')).toBe('px-gutter-sm');
    expect(cn('px-gutter-md', 'px-0')).toBe('px-0');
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
    ).toHaveClass('text-headline-lg', 'text-on-surface');

    rerender(
      <ErrorState
        title="Health check failed"
        description="The API did not return a health payload."
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Health check failed');
    expect(screen.getByRole('alert')).toHaveClass('border-error');
  });
});
