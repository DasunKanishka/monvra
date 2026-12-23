import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor, parseMajorToMinor } from './money';
import { TransactionList, type ListedTransaction } from './transaction-list';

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
  'expense' | 'income' | 'transfer' | 'card_payment' | 'opening_balance';

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function TransactionForm() {
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[] | null>(null);
  const [categories, setCategories] = useState<LedgerCategory[] | null>(null);
  const [transactions, setTransactions] = useState<ListedTransaction[] | null>(
    null,
  );
  const [kind, setKind] = useState<TransactionKind>('expense');
  const [accountId, setAccountId] = useState('');
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [cardAccountId, setCardAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitCategoryId, setSplitCategoryId] = useState('');
  const [splitAmount, setSplitAmount] = useState('');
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
    ] = await Promise.all([
      fetch('/api/ledger/accounts', { credentials: 'include' }),
      fetch('/api/ledger/categories', { credentials: 'include' }),
      fetch('/api/ledger/transactions', { credentials: 'include' }),
      fetch('/api/currencies', { credentials: 'include' }),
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

  useEffect(() => {
    void load();
    function refresh() {
      void load();
    }
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => window.removeEventListener('monvra:ledger-changed', refresh);
  }, []);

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
    const form = new FormData(event.currentTarget);
    const date = String(form.get('date') ?? '');
    const payee = String(form.get('payee') ?? '').trim();
    const notes = String(form.get('notes') ?? '').trim();
    const amountValue = String(form.get('amount') ?? '');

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
        date,
        kind,
        fromAccountId,
        toAccountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee,
        notes,
      };
      if (crossCurrencyTransfer && toAccount) {
        const destinationMinor = parseMajorToMinor(
          String(form.get('destinationAmount') ?? ''),
          minorUnits.get(toAccount.currency) ?? 2,
        );
        if (destinationMinor === null) {
          setError('Enter the destination amount in the destination currency.');
          return;
        }
        body.toAmountMinor = destinationMinor;
        const overrideRate = String(form.get('overrideRate') ?? '').trim();
        if (overrideRate) {
          body.overrideRate = overrideRate;
        }
      }
    } else if (kind === 'card_payment') {
      body = {
        date,
        kind,
        fromAccountId,
        cardAccountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee,
        notes,
      };
    } else if (kind === 'opening_balance') {
      body = {
        date,
        kind,
        accountId,
        amountMinor,
        currency: currencyAccount.currency,
      };
    } else if (splitEnabled) {
      const firstMinor = parseMajorToMinor(
        String(form.get('splitAmountA') ?? ''),
        minorUnit,
      );
      const secondMinor = parseMajorToMinor(splitAmount, minorUnit);
      if (firstMinor === null || secondMinor === null) {
        setError('Split lines must use the original currency.');
        return;
      }
      body = {
        date,
        kind,
        accountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee,
        notes,
        splits: [
          { categoryId, amountMinor: firstMinor },
          { categoryId: splitCategoryId, amountMinor: secondMinor },
        ],
      };
    } else {
      body = {
        date,
        kind,
        accountId,
        amountMinor,
        currency: currencyAccount.currency,
        payee,
        notes,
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

  return (
    <section
      id="transactions"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Transactions</h2>
      <p className="mt-2 max-w-xl text-muted">
        Post income, expense, transfers, card payments, opening balances, and
        reversals. Original amounts stay in the account currency. Balances come
        from posted entries only.
      </p>
      {accounts && categories && transactions ? (
        <>
          {accounts.length === 0 ? (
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
                defaultValue={todayIso()}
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
                  {kind === 'income' || kind === 'expense' ? (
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
                required
              />
              {crossCurrencyTransfer ? (
                <>
                  <Input
                    id="txn-destination-amount"
                    name="destinationAmount"
                    label="Destination amount"
                    inputMode="decimal"
                    required
                  />
                  <Input
                    id="txn-override-rate"
                    name="overrideRate"
                    label="Override rate"
                    inputMode="decimal"
                  />
                </>
              ) : null}
              {kind === 'income' ||
              kind === 'expense' ||
              kind === 'transfer' ||
              kind === 'card_payment' ? (
                <>
                  <Input id="txn-payee" name="payee" label="Payee" />
                  <Input id="txn-notes" name="notes" label="Notes" />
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
              <div className="md:col-span-2">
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
