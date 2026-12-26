import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { listLedgerDrafts, saveLedgerDraft } from '../../lib/ledger-drafts';
import { AccountData } from './account-data';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('exports account data and deletes the account after password confirmation', async () => {
  const user = userEvent.setup();
  const onDeleted = vi.fn();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/account/export') {
      return {
        ok: true,
        json: async () => ({
          user: { email: 'owner@example.com', primaryCurrency: 'LKR' },
        }),
      };
    }
    if (url === '/api/account/delete' && init?.method === 'POST') {
      return { ok: true, json: async () => ({ success: true }) };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:export'),
    revokeObjectURL: vi.fn(),
  });

  window.localStorage.clear();
  const own = { userId: 'user-a', workspaceId: 'personal' };
  const household = { userId: 'user-a', workspaceId: 'household-1' };
  const other = { userId: 'user-b', workspaceId: 'personal' };
  const draft = {
    date: '2026-12-23',
    kind: 'expense',
    accountId: 'acct-cash',
    amount: '10.00',
    payee: 'Market',
    notes: '',
  };
  await saveLedgerDraft(own, draft);
  await saveLedgerDraft(household, draft);
  const otherDraft = await saveLedgerDraft(other, draft);

  render(<AccountData userId="user-a" onDeleted={onDeleted} />);

  expect(
    screen.getByText(
      /includes identity, preference, FX, ledger, import, budget, planning, investment, business, intelligence, household, and developer-platform records/i,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/does not include password hashes/i),
  ).toBeInTheDocument();
  expect(screen.getByText(/local operator path/i)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Export account data' }));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/account/export',
    expect.objectContaining({ credentials: 'include' }),
  );

  await user.type(
    screen.getByLabelText('Password to delete account'),
    password,
  );
  await user.click(screen.getByRole('button', { name: 'Delete account' }));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/account/delete',
    expect.objectContaining({ method: 'POST', credentials: 'include' }),
  );
  expect(onDeleted).toHaveBeenCalled();
  expect(await listLedgerDrafts(own)).toEqual([]);
  expect(await listLedgerDrafts(household)).toEqual([]);
  expect(await listLedgerDrafts(other)).toEqual([otherDraft]);
  window.localStorage.clear();
});

const password = 'correct-horse-battery';
