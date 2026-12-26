import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  deleteLegacyLedgerDrafts,
  hasLegacyLedgerDrafts,
  listLedgerDrafts,
  removeLedgerDraft,
  restoreLegacyLedgerDrafts,
  saveLedgerDraft,
  type LedgerDraft,
  type LedgerDraftScope,
} from '../../lib/ledger-drafts';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor, parseMajorToMinor } from './money';
import {
  TransactionList,
  type ListedTransaction,
  type TransactionTag,
} from './transaction-list';

type CurrencyOption = {
  code: string;
  name: string;
  minorUnit: number;
};

type LedgerAccount = {
  id: string;
  name: string;
  kind: 'bank' | 'cash' | 'credit_card';
  currency: string;
  balanceMinor: number;
};

type LedgerCategory = {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  parentId: string | null;
};

type TransactionKind =
  | 'expense'
  | 'income'
  | 'refund'
  | 'transfer'
  | 'card_payment'
  | 'opening_balance';

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type TransactionFormProps = {
  readOnly?: boolean;
  draftScope?: LedgerDraftScope;
};

export function TransactionForm(props: TransactionFormProps) {
  const scope = props.draftScope;
  return (
    <ScopedTransactionForm
      key={scope ? JSON.stringify([scope.userId, scope.workspaceId]) : 'none'}
      {...props}
    />
  );
}

function ScopedTransactionForm({
  readOnly = false,
  draftScope,
}: TransactionFormProps) {
  const draftUserId = draftScope?.userId ?? '';
  const draftWorkspaceId = draftScope?.workspaceId ?? '';
  const [legacyDraft, setLegacyDraft] = useState(false);
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[] | null>(null);
  const [categories, setCategories] = useState<LedgerCategory[] | null>(null);
  const [transactions, setTransactions] = useState<ListedTransaction[] | null>(
    null,
  );
  const [tags, setTags] = useState<TransactionTag[]>([]);
  const [kind, setKind] = useState<TransactionKind>('expense');
  const [accountId, setAccountId] = useState('');
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [cardAccountId, setCardAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitCategoryId, setSplitCategoryId] = useState('');
  const [splitAmount, setSplitAmount] = useState('');
  const [splitAmountA, setSplitAmountA] = useState('');
  const [date, setDate] = useState(todayIso);
  const [amount, setAmount] = useState('');
  const [payee, setPayee] = useState('');
  const [notes, setNotes] = useState('');
  const [destinationAmount, setDestinationAmount] = useState('');
  const [overrideRate, setOverrideRate] = useState('');
  const [draftId, setDraftId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const minorUnits = useMemo(
    () =>
      new Map(
        currencies.map((currency) => [currency.code, currency.minorUnit]),
      ),
    [currencies],
  );

  async function load() {
    const [
      accountResponse,
      categoryResponse,
      transactionResponse,
      currencyResponse,
      tagResponse,
    ] = await Promise.all([
      fetch('/api/ledger/accounts', { credentials: 'include' }),
      fetch('/api/ledger/categories', { credentials: 'include' }),
      fetch('/api/ledger/transactions', { credentials: 'include' }),
      fetch('/api/currencies', { credentials: 'include' }),
      fetch('/api/budget/tags', { credentials: 'include' }),
    ]);
    if (
      !accountResponse.ok ||
      !categoryResponse.ok ||
      !transactionResponse.ok ||
      !currencyResponse.ok
    ) {
      setError('Could not load transactions.');
      return;
    }
    const accountPayload = (await accountResponse.json()) as {
      accounts: LedgerAccount[];
    };
    const categoryPayload = (await categoryResponse.json()) as {
      categories: LedgerCategory[];
    };
    const transactionPayload = (await transactionResponse.json()) as {
      transactions: ListedTransaction[];
    };
    const currencyPayload = (await currencyResponse.json()) as {
      currencies: CurrencyOption[];
    };
    setAccounts(accountPayload.accounts);
    setCategories(categoryPayload.categories);
    setTransactions(transactionPayload.transactions);
    setCurrencies(currencyPayload.currencies);
    if (tagResponse.ok) {
      const tagPayload = (await tagResponse.json()) as {
        tags: TransactionTag[];
      };
      setTags(tagPayload.tags);
    } else {
      setTags([]);
    }
    setAccountId((current) => current || accountPayload.accounts[0]?.id || '');
    setFromAccountId(
      (current) => current || accountPayload.accounts[0]?.id || '',
    );
    setToAccountId(
      (current) => current || accountPayload.accounts[1]?.id || '',
    );
    setCardAccountId(
      (current) =>
        current ||
        accountPayload.accounts.find(
          (account) => account.kind === 'credit_card',
        )?.id ||
        '',
    );
  }

  function applyDraft(draft: LedgerDraft) {
    setDraftId(draft.id);
    setDate(draft.date);
    setKind(
      draft.kind === 'income' ||
        draft.kind === 'refund' ||
        draft.kind === 'transfer' ||
        draft.kind === 'card_payment' ||
        draft.kind === 'opening_balance'
        ? draft.kind
        : 'expense',
    );
    setAccountId(draft.accountId);
    setFromAccountId(draft.fromAccountId ?? draft.accountId);
    setToAccountId(draft.toAccountId ?? '');
    setCardAccountId(draft.cardAccountId ?? '');
    setCategoryId(draft.categoryId ?? '');
    setAmount(draft.amount);
    setPayee(draft.payee);
    setNotes(draft.notes);
    setDestinationAmount(draft.destinationAmount ?? '');
    setOverrideRate(draft.overrideRate ?? '');
    setSplitEnabled(Boolean(draft.splitEnabled));
    setSplitCategoryId(draft.splitCategoryId ?? '');
    setSplitAmount(draft.splitAmount ?? '');
    setSplitAmountA(draft.splitAmountA ?? '');
  }

  useEffect(() => {
    void load();
    let active = true;
    if (draftUserId && draftWorkspaceId) {
      void listLedgerDrafts({
        userId: draftUserId,
        workspaceId: draftWorkspaceId,
      })
        .then((drafts) => {
          if (!active) return;
          const latest = drafts[0];
          if (latest) {
            applyDraft(latest);
          }
          setLegacyDraft(hasLegacyLedgerDrafts());
        })
        .catch(() => {
          if (active) setError('Could not restore the local draft.');
        });
    }
    function refresh() {
      void load();
    }
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => {
      active = false;
      window.removeEventListener('monvra:ledger-changed', refresh);
    };
  }, [draftUserId, draftWorkspaceId]);

  function onRestoreLegacyDraft() {
    setError(null);
    try {
      const restored = restoreLegacyLedgerDrafts({
        userId: draftUserId,
        workspaceId: draftWorkspaceId,
      });
      if (!restored) {
        setError('Could not restore the older draft.');
        return;
      }
      applyDraft(restored);
      setLegacyDraft(false);
    } catch {
      setError('Could not restore the older draft.');
    }
  }

  function onDeleteLegacyDraft() {
    setError(null);
    try {
      deleteLegacyLedgerDrafts();
      setLegacyDraft(false);
    } catch {
      setError('Could not delete the older draft.');
    }
  }

  async function onSaveDraft() {
    setError(null);
    try {
      const saved = await saveLedgerDraft(
        {
          userId: draftUserId,
          workspaceId: draftWorkspaceId,
        },
        {
          date,
          kind,
          accountId,
          fromAccountId,
          toAccountId,
          cardAccountId,
          categoryId,
          amount,
          destinationAmount,
          overrideRate,
          payee,
          notes,
          splitEnabled,
          splitCategoryId,
          splitAmount,
          splitAmountA,
        },
      );
      setDraftId(saved.id);
    } catch {
      setError('Could not save the draft on this device.');
    }
  }

  const selectedAccount = accounts?.find((account) => account.id === accountId);
  const fromAccount = accounts?.find((account) => account.id === fromAccountId);
  const toAccount = accounts?.find((account) => account.id === toAccountId);
  const crossCurrencyTransfer =
    kind === 'transfer' &&
    Boolean(
      fromAccount && toAccount && fromAccount.currency !== toAccount.currency,
    );
  const visibleCategories =
    categories?.filter((category) =>
      kind === 'income'
        ? category.kind === 'income'
        : category.kind === 'expense',
    ) ?? [];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const postedDate = date;
    const postedPayee = payee.trim();
    const postedNotes = notes.trim();
    const amountValue = amount;

    const currencyAccount =
      kind === 'transfer' || kind === 'card_payment'
        ? fromAccount
        : selectedAccount;
    if (!currencyAccount) {
      setError('Choose an account before posting.');
      return;
    }
    const minorUnit = minorUnits.get(currencyAccount.currency) ?? 2;
    const amountMinor = parseMajorToMinor(amountValue, minorUnit);
    if (amountMinor === null) {
      setError('Enter an amount in the account currency.');
      return;
    }

    let body: Record<string, unknown>;
    if (kind === 'transfer') {
      body = {
        date: postedDate,
        kind,
        fromAccountId,
        toAccountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee: postedPayee,
        notes: postedNotes,
      };
      if (crossCurrencyTransfer && toAccount) {
        const destinationMinor = parseMajorToMinor(
          destinationAmount,
          minorUnits.get(toAccount.currency) ?? 2,
        );
        if (destinationMinor === null) {
          setError('Enter the destination amount in the destination currency.');
          return;
        }
        body.toAmountMinor = destinationMinor;
        const postedOverride = overrideRate.trim();
        if (postedOverride) {
          body.overrideRate = postedOverride;
        }
      }
    } else if (kind === 'card_payment') {
      body = {
        date: postedDate,
        kind,
        fromAccountId,
        cardAccountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee: postedPayee,
        notes: postedNotes,
      };
    } else if (kind === 'opening_balance') {
      body = {
        date: postedDate,
        kind,
        accountId,
        amountMinor,
        currency: currencyAccount.currency,
      };
    } else if (splitEnabled && (kind === 'expense' || kind === 'income')) {
      const firstMinor = parseMajorToMinor(splitAmountA, minorUnit);
      const secondMinor = parseMajorToMinor(splitAmount, minorUnit);
      if (firstMinor === null || secondMinor === null) {
        setError('Split lines must use the original currency.');
        return;
      }
      body = {
        date: postedDate,
        kind,
        accountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee: postedPayee,
        notes: postedNotes,
        splits: [
          { categoryId, amountMinor: firstMinor },
          { categoryId: splitCategoryId, amountMinor: secondMinor },
        ],
      };
    } else {
      body = {
        date: postedDate,
        kind,
        accountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee: postedPayee,
        notes: postedNotes,
        ...(categoryId ? { categoryId } : {}),
      };
    }

    setPending(true);
    try {
      const response = await fetch('/api/ledger/transactions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(
          payload?.error?.message ??
            'Could not post the transaction. Check the values and try again.',
        );
        return;
      }
      if (draftId) {
        const scope = {
          userId: draftUserId,
          workspaceId: draftWorkspaceId,
        };
        await removeLedgerDraft(scope, draftId);
        setDraftId(null);
        const remaining = await listLedgerDrafts(scope);
        if (remaining[0]) {
          applyDraft(remaining[0]);
          window.dispatchEvent(new Event('monvra:ledger-changed'));
          await load();
          return;
        }
      }
      setAmount('');
      setPayee('');
      setNotes('');
      setDestinationAmount('');
      setOverrideRate('');
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await load();
    } catch {
      setError(
        'Could not post the transaction. Check the values and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  async function onReverse(id: string) {
    setError(null);
    try {
      const response = await fetch(`/api/ledger/transactions/${id}/reverse`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: todayIso() }),
      });
      if (!response.ok) {
        setError('Could not reverse the transaction.');
        return;
      }
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await load();
    } catch {
      setError('Could not reverse the transaction.');
    }
  }

  async function onAssignTag(transactionId: string, tagId: string) {
    setError(null);
    try {
      const response = await fetch(
        `/api/budget/transactions/${transactionId}/tags`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tagId }),
        },
      );
      if (!response.ok) {
        setError('Could not assign that tag.');
        return;
      }
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await load();
    } catch {
      setError('Could not assign that tag.');
    }
  }

  async function onToggleBudget(
    transactionId: string,
    excludedFromBudget: boolean,
  ) {
    setError(null);
    try {
      const response = await fetch(
        `/api/ledger/transactions/${transactionId}/budget`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ excludedFromBudget }),
        },
      );
      if (!response.ok) {
        setError('Could not update the budget exclusion.');
        return;
      }
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await load();
    } catch {
      setError('Could not update the budget exclusion.');
    }
  }

  return (
    <section
      id="transactions"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Transactions</h2>
      <p className="mt-2 max-w-xl text-muted">
        Post income, expense, transfers, card payments, opening balances, and
        reversals. Original amounts stay in the account currency. Balances come
        from posted entries only. Unposted drafts stay on this device until you
        post them.
      </p>
      {legacyDraft && !readOnly ? (
        <div className="mt-6 max-w-xl rounded-[var(--radius-control)] border border-line p-4">
          <p className="text-sm text-ink">
            An older draft exists on this device and is not assigned to a user
            or workspace. Restore it only if it is yours and belongs in the
            current workspace.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={!accounts?.length || pending}
              onClick={onRestoreLegacyDraft}
            >
              Restore older draft
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onDeleteLegacyDraft}
            >
              Delete older draft
            </Button>
          </div>
        </div>
      ) : null}
      {accounts && categories && transactions ? (
        <>
          {readOnly ? (
            <p className="mt-6 text-sm text-muted">
              A viewer can read household books. Posting stays closed.
            </p>
          ) : accounts.length === 0 ? (
            <p className="mt-6 text-sm text-muted">
              Create an account before posting.
            </p>
          ) : (
            <form
              className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
              onSubmit={onSubmit}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="txn-kind"
              >
                Transaction kind
                <select
                  id="txn-kind"
                  name="kind"
                  aria-label="Transaction kind"
                  className={selectClass}
                  value={kind}
                  onChange={(event) =>
                    setKind(event.target.value as TransactionKind)
                  }
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                  <option value="refund">Refund</option>
                  <option value="transfer">Transfer</option>
                  <option value="card_payment">Card payment</option>
                  <option value="opening_balance">Opening balance</option>
                </select>
              </label>
              <Input
                id="txn-date"
                name="date"
                label="Date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                required
              />
              {kind === 'transfer' || kind === 'card_payment' ? (
                <>
                  <label
                    className="flex flex-col gap-2 text-sm text-ink"
                    htmlFor="txn-from"
                  >
                    From account
                    <select
                      id="txn-from"
                      aria-label="From account"
                      className={selectClass}
                      value={fromAccountId}
                      onChange={(event) => setFromAccountId(event.target.value)}
                    >
                      {accounts
                        .filter((account) =>
                          kind === 'card_payment'
                            ? account.kind !== 'credit_card'
                            : true,
                        )
                        .map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {kind === 'transfer' ? (
                    <label
                      className="flex flex-col gap-2 text-sm text-ink"
                      htmlFor="txn-to"
                    >
                      To account
                      <select
                        id="txn-to"
                        aria-label="To account"
                        className={selectClass}
                        value={toAccountId}
                        onChange={(event) => setToAccountId(event.target.value)}
                      >
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label
                      className="flex flex-col gap-2 text-sm text-ink"
                      htmlFor="txn-card"
                    >
                      Card account
                      <select
                        id="txn-card"
                        aria-label="Card account"
                        className={selectClass}
                        value={cardAccountId}
                        onChange={(event) =>
                          setCardAccountId(event.target.value)
                        }
                      >
                        {accounts
                          .filter((account) => account.kind === 'credit_card')
                          .map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </>
              ) : (
                <>
                  <label
                    className="flex flex-col gap-2 text-sm text-ink"
                    htmlFor="txn-account"
                  >
                    Account
                    <select
                      id="txn-account"
                      aria-label="Account"
                      className={selectClass}
                      value={accountId}
                      onChange={(event) => setAccountId(event.target.value)}
                    >
                      {accounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {kind === 'income' ||
                  kind === 'expense' ||
                  kind === 'refund' ? (
                    <label
                      className="flex flex-col gap-2 text-sm text-ink"
                      htmlFor="txn-category"
                    >
                      Category
                      <select
                        id="txn-category"
                        aria-label="Category"
                        className={selectClass}
                        value={categoryId}
                        onChange={(event) => setCategoryId(event.target.value)}
                      >
                        <option value="">Uncategorised</option>
                        {visibleCategories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </>
              )}
              <Input
                id="txn-amount"
                name="amount"
                label="Transaction amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
              {crossCurrencyTransfer ? (
                <>
                  <Input
                    id="txn-destination-amount"
                    name="destinationAmount"
                    label="Destination amount"
                    inputMode="decimal"
                    value={destinationAmount}
                    onChange={(event) =>
                      setDestinationAmount(event.target.value)
                    }
                    required
                  />
                  <Input
                    id="txn-override-rate"
                    name="overrideRate"
                    label="Override rate"
                    inputMode="decimal"
                    value={overrideRate}
                    onChange={(event) => setOverrideRate(event.target.value)}
                  />
                </>
              ) : null}
              {kind === 'income' ||
              kind === 'expense' ||
              kind === 'refund' ||
              kind === 'transfer' ||
              kind === 'card_payment' ? (
                <>
                  <Input
                    id="txn-payee"
                    name="payee"
                    label="Payee"
                    value={payee}
                    onChange={(event) => setPayee(event.target.value)}
                  />
                  <Input
                    id="txn-notes"
                    name="notes"
                    label="Notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </>
              ) : null}
              {kind === 'expense' || kind === 'income' ? (
                <label className="flex items-center gap-2 text-sm text-ink md:col-span-2">
                  <input
                    type="checkbox"
                    checked={splitEnabled}
                    onChange={(event) => setSplitEnabled(event.target.checked)}
                  />
                  Split this amount
                </label>
              ) : null}
              {splitEnabled && (kind === 'expense' || kind === 'income') ? (
                <>
                  <Input
                    id="txn-split-a"
                    name="splitAmountA"
                    label="First split amount"
                    inputMode="decimal"
                    value={splitAmountA}
                    onChange={(event) => setSplitAmountA(event.target.value)}
                  />
                  <label
                    className="flex flex-col gap-2 text-sm text-ink"
                    htmlFor="txn-split-category"
                  >
                    Second split category
                    <select
                      id="txn-split-category"
                      aria-label="Second split category"
                      className={selectClass}
                      value={splitCategoryId}
                      onChange={(event) =>
                        setSplitCategoryId(event.target.value)
                      }
                    >
                      <option value="">Choose a category</option>
                      {visibleCategories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Input
                    id="txn-split-b"
                    name="splitAmountB"
                    label="Second split amount"
                    inputMode="decimal"
                    value={splitAmount}
                    onChange={(event) => setSplitAmount(event.target.value)}
                  />
                </>
              ) : null}
              {draftId ? (
                <p className="text-sm text-muted md:col-span-2">
                  Unposted draft saved on this device. It does not change posted
                  balances.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3 md:col-span-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void onSaveDraft()}
                >
                  Save draft
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? 'Posting transaction' : 'Post transaction'}
                </Button>
              </div>
            </form>
          )}
          <div className="mt-6">
            <h3 className="font-serif text-xl text-ink">Derived balances</h3>
            {accounts.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No accounts yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2 text-sm">
                {accounts.map((account) => (
                  <li key={account.id} className="text-muted">
                    {account.name} · {account.currency} ·{' '}
                    {formatMinor(
                      account.balanceMinor,
                      minorUnits.get(account.currency) ?? 2,
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <TransactionList
            transactions={transactions}
            minorUnits={minorUnits}
            onReverse={(id) => void onReverse(id)}
            tags={tags}
            onAssignTag={(id, tagId) => void onAssignTag(id, tagId)}
            onToggleBudget={(id, excluded) => void onToggleBudget(id, excluded)}
            readOnly={readOnly}
          />
        </>
      ) : error ? null : (
        <p className="mt-4 text-sm text-muted">Loading transactions</p>
      )}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </section>
  );
}
