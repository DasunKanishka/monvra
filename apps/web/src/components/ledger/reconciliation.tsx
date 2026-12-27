import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { WriteGuard } from '../ui/write-guard';
import { formatMinor, parseMajorToMinor } from './money';

type LedgerAccount = {
  id: string;
  name: string;
  currency: string;
};

type ListedTransaction = {
  id: string;
  kind: string;
  accountId: string;
  payee: string;
  originalAmountMinor: number;
  originalCurrency: string;
  reversed: boolean;
  cleared: boolean;
};

type Session = {
  id: string;
  status: string;
  clearedTotalMinor: number;
  differenceMinor: number;
  statementBalanceMinor: number;
  statementCurrency: string;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function Reconciliation({ readOnly = false }: { readOnly?: boolean }) {
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [transactions, setTransactions] = useState<ListedTransaction[]>([]);
  const [minorUnits, setMinorUnits] = useState(new Map<string, number>());
  const [accountId, setAccountId] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const [accountResponse, transactionResponse, currencyResponse] =
      await Promise.all([
        fetch('/api/ledger/accounts', { credentials: 'include' }),
        fetch('/api/ledger/transactions', { credentials: 'include' }),
        fetch('/api/currencies', { credentials: 'include' }),
      ]);
    if (
      !accountResponse.ok ||
      !transactionResponse.ok ||
      !currencyResponse.ok
    ) {
      setError('Could not load reconciliation.');
      return;
    }
    const accountPayload = (await accountResponse.json()) as {
      accounts: LedgerAccount[];
    };
    const transactionPayload = (await transactionResponse.json()) as {
      transactions: ListedTransaction[];
    };
    const currencyPayload = (await currencyResponse.json()) as {
      currencies: Array<{ code: string; minorUnit: number }>;
    };
    setAccounts(accountPayload.accounts);
    setTransactions(transactionPayload.transactions);
    setMinorUnits(
      new Map(
        currencyPayload.currencies.map((currency) => [
          currency.code,
          currency.minorUnit,
        ]),
      ),
    );
    setAccountId((current) => current || accountPayload.accounts[0]?.id || '');
  }

  useEffect(() => {
    void load();
  }, []);

  const selected = accounts.find((account) => account.id === accountId);
  const accountTransactions = transactions.filter(
    (transaction) =>
      transaction.accountId === accountId && !transaction.reversed,
  );

  async function onStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!selected) {
      setError('Choose an account to reconcile.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const rawBalance = String(form.get('statementBalance') ?? '').trim();
    const statementBalanceMinor =
      rawBalance === '0' || rawBalance === '0.00'
        ? 0
        : parseMajorToMinor(rawBalance, minorUnits.get(selected.currency) ?? 2);
    if (statementBalanceMinor === null) {
      setError('Enter the statement balance.');
      return;
    }
    const response = await fetch('/api/ledger/reconciliations', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        accountId: selected.id,
        statementDate: String(form.get('statementDate') ?? todayIso()),
        statementBalanceMinor,
        statementCurrency: selected.currency,
      }),
    });
    if (!response.ok) {
      setError('Could not start reconciliation.');
      return;
    }
    setSession((await response.json()) as Session);
  }

  async function onClear(transactionId: string) {
    if (!session) {
      return;
    }
    setError(null);
    const response = await fetch(
      `/api/ledger/reconciliations/${session.id}/clear`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transactionIds: [transactionId] }),
      },
    );
    if (!response.ok) {
      setError('Could not mark the transaction cleared.');
      return;
    }
    const payload = (await response.json()) as Session;
    setSession({ ...session, ...payload });
    await load();
  }

  async function onFinish() {
    if (!session) {
      return;
    }
    setError(null);
    const response = await fetch(
      `/api/ledger/reconciliations/${session.id}/finish`,
      {
        method: 'POST',
        credentials: 'include',
      },
    );
    const payload = (await response.json()) as Session & {
      error?: { message?: string };
      differenceMinor?: number;
    };
    if (!response.ok) {
      setSession({
        ...session,
        differenceMinor: payload.differenceMinor ?? session.differenceMinor,
      });
      setError(
        payload.error?.message ?? 'Cleared total does not match the statement.',
      );
      return;
    }
    setSession(payload);
  }

  return (
    <section
      id="reconciliation"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Reconciliation</h2>
      <p className="mt-2 max-w-xl text-muted">
        Match posted transactions to a statement date and balance. A mismatch
        stays visible. Monvra will not invent a balancing entry.
      </p>
      <WriteGuard readOnly={readOnly}>
        <form
          className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
          onSubmit={onStart}
        >
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="recon-account"
          >
            Reconcile account
            <select
              id="recon-account"
              aria-label="Reconcile account"
              className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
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
          <Input
            id="recon-date"
            name="statementDate"
            label="Statement date"
            type="date"
            defaultValue={todayIso()}
          />
          <Input
            id="recon-balance"
            name="statementBalance"
            label="Statement balance"
            inputMode="decimal"
          />
          <div className="md:col-span-2">
            <Button type="submit">Start reconciliation</Button>
          </div>
        </form>
      </WriteGuard>
      {session ? (
        <div className="mt-6">
          <p className="text-sm text-muted">
            Cleared total{' '}
            {formatMinor(
              session.clearedTotalMinor,
              minorUnits.get(session.statementCurrency) ?? 2,
            )}{' '}
            · Difference{' '}
            {formatMinor(
              session.differenceMinor,
              minorUnits.get(session.statementCurrency) ?? 2,
            )}
          </p>
          <ul className="mt-4 flex flex-col gap-3">
            {accountTransactions.map((transaction) => {
              const label =
                transaction.payee || transaction.kind.replace('_', ' ');
              return (
                <li key={transaction.id} className="text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={transaction.cleared}
                      aria-label={`Clear ${label}`}
                      disabled={readOnly}
                      onChange={() => void onClear(transaction.id)}
                    />
                    {label} ·{' '}
                    {formatMinor(
                      transaction.originalAmountMinor,
                      minorUnits.get(transaction.originalCurrency) ?? 2,
                    )}{' '}
                    {transaction.originalCurrency}
                  </label>
                </li>
              );
            })}
          </ul>
          {session.status === 'finished' ? (
            <p className="mt-4 text-sm text-ink">Reconciliation finished.</p>
          ) : readOnly ? null : (
            <Button className="mt-4" onClick={() => void onFinish()}>
              Finish reconciliation
            </Button>
          )}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </section>
  );
}
