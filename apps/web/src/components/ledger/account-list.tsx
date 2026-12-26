import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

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

const KIND_LABEL: Record<LedgerAccount['kind'], string> = {
  bank: 'bank',
  cash: 'cash',
  credit_card: 'credit card',
};

function formatMinor(amountMinor: number, minorUnit: number): string {
  const negative = amountMinor < 0;
  const absolute = Math.abs(amountMinor);
  if (minorUnit === 0) {
    return `${negative ? '-' : ''}${absolute}`;
  }
  const padded = String(absolute).padStart(minorUnit + 1, '0');
  return `${negative ? '-' : ''}${padded.slice(0, -minorUnit)}.${padded.slice(-minorUnit)}`;
}

export function AccountList({ readOnly = false }: { readOnly?: boolean }) {
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[] | null>(null);
  const [categories, setCategories] = useState<LedgerCategory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAccount, setPendingAccount] = useState(false);
  const [pendingCategory, setPendingCategory] = useState(false);

  async function load() {
    const [accountResponse, categoryResponse, currencyResponse] =
      await Promise.all([
        fetch('/api/ledger/accounts', { credentials: 'include' }),
        fetch('/api/ledger/categories', { credentials: 'include' }),
        fetch('/api/currencies', { credentials: 'include' }),
      ]);
    if (!accountResponse.ok || !categoryResponse.ok || !currencyResponse.ok) {
      setError('Could not load accounts and categories.');
      return;
    }
    const accountPayload = (await accountResponse.json()) as {
      accounts: LedgerAccount[];
    };
    const categoryPayload = (await categoryResponse.json()) as {
      categories: LedgerCategory[];
    };
    const currencyPayload = (await currencyResponse.json()) as {
      currencies: CurrencyOption[];
    };
    setAccounts(accountPayload.accounts);
    setCategories(categoryPayload.categories);
    setCurrencies(currencyPayload.currencies);
  }

  useEffect(() => {
    void load();
    function refresh() {
      void load();
    }
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => window.removeEventListener('monvra:ledger-changed', refresh);
  }, []);

  async function onCreateAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setPendingAccount(true);
    try {
      const response = await fetch('/api/ledger/accounts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: String(form.get('name') ?? '').trim(),
          kind: String(form.get('kind') ?? ''),
          currency: String(form.get('currency') ?? ''),
        }),
      });
      if (!response.ok) {
        setError(
          'Could not create the account. Check the values and try again.',
        );
        return;
      }
      formElement.reset();
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await load();
    } catch {
      setError('Could not create the account. Check the values and try again.');
    } finally {
      setPendingAccount(false);
    }
  }

  async function onCreateCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const parentId = String(form.get('parentId') ?? '');
    setPendingCategory(true);
    try {
      const response = await fetch('/api/ledger/categories', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: String(form.get('name') ?? '').trim(),
          kind: String(form.get('kind') ?? ''),
          ...(parentId ? { parentId } : {}),
        }),
      });
      if (!response.ok) {
        setError(
          'Could not create the category. Check the values and try again.',
        );
        return;
      }
      formElement.reset();
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await load();
    } catch {
      setError(
        'Could not create the category. Check the values and try again.',
      );
    } finally {
      setPendingCategory(false);
    }
  }

  const minorUnits = new Map(
    currencies.map((currency) => [currency.code, currency.minorUnit]),
  );

  return (
    <section
      id="accounts"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Accounts</h2>
      <p className="mt-2 max-w-xl text-muted">
        Create the bank, cash, and credit-card accounts you actually use. Empty
        books stay empty. Balances come from posted entries only.
      </p>
      {accounts && categories ? (
        <>
          {readOnly ? null : (
            <form
              className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
              onSubmit={onCreateAccount}
            >
              <Input id="account-name" name="name" label="Account name" />
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="account-kind"
              >
                Account kind
                <select
                  id="account-kind"
                  name="kind"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
                  defaultValue="cash"
                >
                  <option value="bank">Bank</option>
                  <option value="cash">Cash</option>
                  <option value="credit_card">Credit card</option>
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="account-currency"
              >
                Account currency
                <select
                  id="account-currency"
                  name="currency"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
                  defaultValue="LKR"
                >
                  {currencies.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} — {currency.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="md:col-span-2">
                <Button type="submit" disabled={pendingAccount}>
                  {pendingAccount ? 'Creating account' : 'Create account'}
                </Button>
              </div>
            </form>
          )}
          {accounts.length === 0 ? (
            <p className="mt-6 text-sm text-muted">No accounts yet.</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {accounts.map((account) => (
                <li
                  key={account.id}
                  className="border-t border-line pt-3 text-sm"
                >
                  <p className="font-medium text-ink">{account.name}</p>
                  <p className="text-muted">
                    {KIND_LABEL[account.kind]} · {account.currency} ·{' '}
                    {formatMinor(
                      account.balanceMinor,
                      minorUnits.get(account.currency) ?? 2,
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-8 font-serif text-xl text-ink">Categories</h3>
          {readOnly ? null : (
            <form
              className="mt-4 grid max-w-xl gap-4 md:grid-cols-2"
              onSubmit={onCreateCategory}
            >
              <Input id="category-name" name="name" label="Category name" />
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="category-kind"
              >
                Category kind
                <select
                  id="category-kind"
                  name="kind"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
                  defaultValue="expense"
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink md:col-span-2"
                htmlFor="category-parent"
              >
                Parent category
                <select
                  id="category-parent"
                  name="parentId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
                  defaultValue=""
                >
                  <option value="">None</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="md:col-span-2">
                <Button type="submit" disabled={pendingCategory}>
                  {pendingCategory ? 'Creating category' : 'Create category'}
                </Button>
              </div>
            </form>
          )}
          {categories.length === 0 ? (
            <p className="mt-6 text-sm text-muted">No categories yet.</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {categories.map((category) => (
                <li
                  key={category.id}
                  className="border-t border-line pt-3 text-sm"
                >
                  <p className="font-medium text-ink">{category.name}</p>
                  <p className="text-muted">{category.kind}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : error ? null : (
        <p className="mt-4 text-sm text-muted">Loading accounts</p>
      )}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </section>
  );
}
