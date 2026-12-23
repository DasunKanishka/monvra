import { afterEach, expect, test } from 'vitest';
import {
  listLedgerDrafts,
  removeLedgerDraft,
  saveLedgerDraft,
} from './ledger-drafts';

afterEach(async () => {
  const drafts = await listLedgerDrafts();
  await Promise.all(drafts.map((draft) => removeLedgerDraft(draft.id)));
});

test('saves and restores an unposted transaction draft on the device', async () => {
  const saved = await saveLedgerDraft({
    date: '2026-12-23',
    kind: 'expense',
    accountId: 'acct-cash',
    amount: '25.00',
    payee: 'Market',
    notes: 'weekly shop',
  });

  expect(saved.id).toBeTruthy();
  expect(await listLedgerDrafts()).toEqual([
    expect.objectContaining({
      id: saved.id,
      amount: '25.00',
      payee: 'Market',
      kind: 'expense',
    }),
  ]);
});

test('removing a posted draft leaves no stored draft', async () => {
  const saved = await saveLedgerDraft({
    date: '2026-12-23',
    kind: 'expense',
    accountId: 'acct-cash',
    amount: '10.00',
    payee: 'Bus',
    notes: '',
  });

  await removeLedgerDraft(saved.id);
  expect(await listLedgerDrafts()).toEqual([]);
});
