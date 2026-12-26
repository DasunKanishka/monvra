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

export type LedgerDraftScope = {
  userId: string;
  workspaceId: string;
};

const LEGACY_STORAGE_KEY = 'monvra-ledger-drafts';

function userPrefix(userId: string): string {
  return `${LEGACY_STORAGE_KEY}:${encodeURIComponent(userId)}:`;
}

function storageKey(scope: LedgerDraftScope): string {
  if (!scope.userId || !scope.workspaceId) {
    throw new Error('A signed-in user and workspace are required for drafts');
  }
  return userPrefix(scope.userId) + encodeURIComponent(scope.workspaceId);
}

function readKey(key: string): LedgerDraft[] {
  const raw = window.localStorage.getItem(key);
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

function writeDrafts(scope: LedgerDraftScope, drafts: LedgerDraft[]): void {
  window.localStorage.setItem(storageKey(scope), JSON.stringify(drafts));
}

export async function listLedgerDrafts(
  scope: LedgerDraftScope,
): Promise<LedgerDraft[]> {
  return readKey(storageKey(scope));
}

export async function saveLedgerDraft(
  scope: LedgerDraftScope,
  input: LedgerDraftInput,
): Promise<LedgerDraft> {
  const draft: LedgerDraft = { ...input, id: crypto.randomUUID() };
  const remaining = readKey(storageKey(scope)).slice(1);
  writeDrafts(scope, [draft, ...remaining]);
  return draft;
}

export async function removeLedgerDraft(
  scope: LedgerDraftScope,
  id: string,
): Promise<void> {
  writeDrafts(
    scope,
    readKey(storageKey(scope)).filter((draft) => draft.id !== id),
  );
}

export function hasLegacyLedgerDrafts(): boolean {
  return window.localStorage.getItem(LEGACY_STORAGE_KEY) !== null;
}

export function restoreLegacyLedgerDrafts(
  scope: LedgerDraftScope,
): LedgerDraft | null {
  const legacy = readKey(LEGACY_STORAGE_KEY);
  if (legacy.length === 0) return null;
  writeDrafts(scope, [...legacy, ...readKey(storageKey(scope))]);
  window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  return legacy[0]!;
}

export function deleteLegacyLedgerDrafts(): void {
  window.localStorage.removeItem(LEGACY_STORAGE_KEY);
}

export function deleteUserLedgerDrafts(userId: string): void {
  const prefix = userPrefix(userId);
  const keys: string[] = [];
  for (let index = 0; index < window.localStorage.length; index++) {
    const key = window.localStorage.key(index);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  for (const key of keys) window.localStorage.removeItem(key);
}
