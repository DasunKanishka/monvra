export type LedgerDraftInput = {
  date: string;
  kind: string;
  accountId: string;
  fromAccountId?: string;
  toAccountId?: string;
  cardAccountId?: string;
  categoryId?: string;
  amount: string;
  destinationAmount?: string;
  overrideRate?: string;
  payee: string;
  notes: string;
  splitEnabled?: boolean;
  splitCategoryId?: string;
  splitAmount?: string;
  splitAmountA?: string;
};

export type LedgerDraft = LedgerDraftInput & { id: string };

const STORAGE_KEY = 'monvra-ledger-drafts';

function readDrafts(): LedgerDraft[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LedgerDraft[]) : [];
  } catch {
    return [];
  }
}

function writeDrafts(drafts: LedgerDraft[]): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
}

export async function listLedgerDrafts(): Promise<LedgerDraft[]> {
  return readDrafts();
}

export async function saveLedgerDraft(
  input: LedgerDraftInput,
): Promise<LedgerDraft> {
  const draft: LedgerDraft = { ...input, id: crypto.randomUUID() };
  writeDrafts([draft]);
  return draft;
}

export async function removeLedgerDraft(id: string): Promise<void> {
  writeDrafts(readDrafts().filter((draft) => draft.id !== id));
}
