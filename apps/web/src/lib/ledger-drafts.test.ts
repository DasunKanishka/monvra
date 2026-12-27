import { afterEach, expect, test } from 'vitest';
import {
  deleteUserLedgerDrafts,
  deleteLegacyLedgerDrafts,
  hasLegacyLedgerDrafts,
  listLedgerDrafts,
  removeLedgerDraft,
  restoreLegacyLedgerDrafts,
  saveLedgerDraft,
} from './ledger-drafts';

const scope = { userId: 'user-a', workspaceId: 'personal' };
const input = {
  date: '2026-12-23',
  kind: 'expense',
  accountId: 'acct-cash',
  amount: '25.00',
  payee: 'Market',
  notes: 'weekly shop',
};

afterEach(() => {
  window.localStorage.clear();
});

test('saves and restores an unposted transaction draft on the device', async () => {
  const saved = await saveLedgerDraft(scope, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: 'acct-cash',
    amount: '25.00',
    payee: 'Market',
    notes: 'weekly shop',
  });

  expect(saved.id).toBeTruthy();
  expect(await listLedgerDrafts(scope)).toEqual([
    expect.objectContaining({
      id: saved.id,
      amount: '25.00',
      payee: 'Market',
      kind: 'expense',
    }),
  ]);
});

test('removing a posted draft leaves no stored draft', async () => {
  const saved = await saveLedgerDraft(scope, {
    date: '2026-12-23',
    kind: 'expense',
    accountId: 'acct-cash',
    amount: '10.00',
    payee: 'Bus',
    notes: '',
  });

  await removeLedgerDraft(scope, saved.id);
  expect(await listLedgerDrafts(scope)).toEqual([]);
});

test('drafts are isolated by user and workspace', async () => {
  const otherUser = { userId: 'user-b', workspaceId: 'personal' };
  const household = { userId: 'user-a', workspaceId: 'household-1' };
  const first = await saveLedgerDraft(scope, input);
  expect(await listLedgerDrafts(otherUser)).toEqual([]);
  expect(await listLedgerDrafts(household)).toEqual([]);

  const second = await saveLedgerDraft(otherUser, { ...input, payee: 'Other' });
  const third = await saveLedgerDraft(household, {
    ...input,
    payee: 'Household',
  });
  await removeLedgerDraft(otherUser, first.id);
  expect(await listLedgerDrafts(scope)).toEqual([first]);
  expect(await listLedgerDrafts(otherUser)).toEqual([second]);
  expect(await listLedgerDrafts(household)).toEqual([third]);

  deleteUserLedgerDrafts(scope.userId);
  expect(await listLedgerDrafts(scope)).toEqual([]);
  expect(await listLedgerDrafts(household)).toEqual([]);
  expect(await listLedgerDrafts(otherUser)).toEqual([second]);
});

test('legacy drafts remain unassigned until explicitly restored or deleted', async () => {
  const legacy = { ...input, id: 'legacy-draft' };
  window.localStorage.setItem('monvra-ledger-drafts', JSON.stringify([legacy]));
  expect(await listLedgerDrafts(scope)).toEqual([]);
  expect(hasLegacyLedgerDrafts()).toBe(true);

  const current = await saveLedgerDraft(scope, { ...input, payee: 'Current' });
  expect(restoreLegacyLedgerDrafts(scope)).toEqual(legacy);
  expect(hasLegacyLedgerDrafts()).toBe(false);
  expect(await listLedgerDrafts(scope)).toEqual([legacy, current]);

  window.localStorage.setItem('monvra-ledger-drafts', JSON.stringify([legacy]));
  deleteLegacyLedgerDrafts();
  expect(hasLegacyLedgerDrafts()).toBe(false);
  expect(await listLedgerDrafts(scope)).toEqual([legacy, current]);
});
