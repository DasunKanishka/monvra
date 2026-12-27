import { afterEach, expect, test, vi } from 'vitest';
import { installWorkspaceFetch, setSelectedWorkspaceId } from './workspace';

afterEach(() => {
  setSelectedWorkspaceId(null);
  vi.unstubAllGlobals();
});

test('adds the selected household header only to workspace-scoped financial requests', async () => {
  const fetchMock = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
  const restore = installWorkspaceFetch();
  setSelectedWorkspaceId('household-1');

  await fetch('/api/ledger/accounts', { credentials: 'include' });
  await fetch('/api/fx/rates', { credentials: 'include' });
  await fetch('/api/workspaces', { credentials: 'include' });

  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    '/api/ledger/accounts',
    expect.objectContaining({
      credentials: 'include',
      headers: expect.any(Headers),
    }),
  );
  const ledgerCall = fetchMock.mock.calls[0] as
    [string, RequestInit] | undefined;
  expect(new Headers(ledgerCall?.[1].headers).get('x-monvra-workspace')).toBe(
    'household-1',
  );
  expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/fx/rates', {
    credentials: 'include',
  });
  expect(fetchMock).toHaveBeenNthCalledWith(3, '/api/workspaces', {
    credentials: 'include',
  });

  restore();
});

test('a missing selected workspace leaves personal requests unchanged', async () => {
  const fetchMock = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
  const restore = installWorkspaceFetch();

  await fetch('/api/ledger/accounts', { credentials: 'include' });

  expect(fetchMock).toHaveBeenCalledWith('/api/ledger/accounts', {
    credentials: 'include',
  });
  restore();
});
