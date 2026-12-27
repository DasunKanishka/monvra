import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { BackupStatus } from './backup-status';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test.each([
  ['failed', /latest backup failed/i],
  ['overdue', /no successful backup.*36 hours/i],
])(
  'shows an accessible warning when backup status is %s',
  async (state, text) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ warning: true, state }),
      })),
    );
    render(<BackupStatus />);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  },
);

test('hides the warning when backups are healthy', async () => {
  const fetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ warning: false, state: 'healthy' }),
  }));
  vi.stubGlobal('fetch', fetch);
  const { container } = render(<BackupStatus />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
