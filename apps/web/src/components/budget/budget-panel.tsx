import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor } from '../ledger/money';

type CurrencyOption = {
  code: string;
  name: string;
  minorUnit: number;
};

type LedgerCategory = {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  parentId: string | null;
};

type BudgetPeriod = {
  id: string;
  startOn: string;
  endOn: string;
  currency: string;
  status: 'open' | 'closed';
};

type Envelope = {
  id: string;
  name: string;
  categoryId: string | null;
  rolloverMode: 'none' | 'positive' | 'positive_and_negative';
  archived: boolean;
};

type EnvelopeSummary = Envelope & {
  allocatedMinor: number;
  rolloverMinor: number;
  spentMinor: number;
  availableMinor: number;
};

type SafeToSpend = {
  postedIncomeMinor: number;
  allocatedMinor: number;
  rolloverMinor: number;
  spentMinor: number;
  unallocatedMinor: number;
  reservedMinor: number;
  planningCommitmentsMinor: number;
  planningPending: boolean;
  safeToSpendMinor: number;
  unpaidBillsMinor?: number;
  loanPaymentsDueMinor?: number;
  goalContributionsMinor?: number;
  coveredByEnvelopeMinor?: number;
};

type BudgetTag = {
  id: string;
  name: string;
};

type WatchlistSummary = {
  id: string;
  name: string;
  totalMinor: number;
  periodAmountMinor: number | null;
  breached: boolean;
  matches: Array<{
    transactionId: string;
    payee: string;
    amountMinor: number;
  }>;
};

type PeriodSummary = {
  period: BudgetPeriod;
  postedIncomeMinor: number;
  allocatedMinor: number;
  availableToAllocateMinor: number;
  uncategorisedSpentMinor: number;
  envelopes: EnvelopeSummary[];
  unconverted: Array<{
    transactionId: string;
    amountMinor: number;
    currency: string;
  }>;
  watchlists: WatchlistSummary[];
  alerts: Array<{ kind: string; envelopeId?: string; watchlistId?: string }>;
  safeToSpend: SafeToSpend;
};

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

function parseAllocationMajor(value: string, minorUnit: number): number | null {
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > minorUnit) {
    return null;
  }
  const padded = fraction.padEnd(minorUnit, '0');
  const minor = Number(`${whole}${padded}`);
  return Number.isSafeInteger(minor) && minor >= 0 ? minor : null;
}

export function BudgetPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [categories, setCategories] = useState<LedgerCategory[] | null>(null);
  const [periods, setPeriods] = useState<BudgetPeriod[] | null>(null);
  const [envelopes, setEnvelopes] = useState<Envelope[] | null>(null);
  const [tags, setTags] = useState<BudgetTag[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [summary, setSummary] = useState<PeriodSummary | null>(null);
  const [fullSafeToSpend, setFullSafeToSpend] = useState<SafeToSpend | null>(
    null,
  );
  const [primaryCurrency, setPrimaryCurrency] = useState('LKR');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const minorUnits = useMemo(
    () =>
      new Map(
        currencies.map((currency) => [currency.code, currency.minorUnit]),
      ),
    [currencies],
  );
  const expenseCategories = (categories ?? []).filter(
    (category) => category.kind === 'expense',
  );
  const selectedPeriod =
    periods?.find((period) => period.id === selectedPeriodId) ?? periods?.[0];
  const selectedMinorUnit =
    minorUnits.get(selectedPeriod?.currency ?? primaryCurrency) ?? 2;

  async function load() {
    const [
      periodResponse,
      envelopeResponse,
      categoryResponse,
      currencyResponse,
      preferenceResponse,
      tagResponse,
      planningSafeResponse,
    ] = await Promise.all([
      fetch('/api/budget/periods', { credentials: 'include' }),
      fetch('/api/budget/envelopes', { credentials: 'include' }),
      fetch('/api/ledger/categories', { credentials: 'include' }),
      fetch('/api/currencies', { credentials: 'include' }),
      fetch('/api/preferences', { credentials: 'include' }),
      fetch('/api/budget/tags', { credentials: 'include' }),
      fetch('/api/planning/safe-to-spend', { credentials: 'include' }),
    ]);
    if (
      !periodResponse.ok ||
      !envelopeResponse.ok ||
      !categoryResponse.ok ||
      !currencyResponse.ok ||
      !preferenceResponse.ok ||
      !tagResponse.ok
    ) {
      setError('Could not load budgets.');
      return;
    }
    const periodPayload = (await periodResponse.json()) as {
      periods: BudgetPeriod[];
    };
    const envelopePayload = (await envelopeResponse.json()) as {
      envelopes: Envelope[];
    };
    const categoryPayload = (await categoryResponse.json()) as {
      categories: LedgerCategory[];
    };
    const currencyPayload = (await currencyResponse.json()) as {
      currencies: CurrencyOption[];
    };
    const preferencePayload = (await preferenceResponse.json()) as {
      primaryCurrency: string;
    };
    const tagPayload = (await tagResponse.json()) as { tags: BudgetTag[] };
    if (planningSafeResponse.ok) {
      setFullSafeToSpend((await planningSafeResponse.json()) as SafeToSpend);
    } else {
      setFullSafeToSpend(null);
    }
    setPeriods(periodPayload.periods);
    setEnvelopes(envelopePayload.envelopes);
    setCategories(categoryPayload.categories);
    setCurrencies(currencyPayload.currencies);
    setPrimaryCurrency(preferencePayload.primaryCurrency);
    setTags(tagPayload.tags);
    const nextPeriodId =
      selectedPeriodId &&
      periodPayload.periods.some((period) => period.id === selectedPeriodId)
        ? selectedPeriodId
        : (periodPayload.periods[0]?.id ?? '');
    setSelectedPeriodId(nextPeriodId);
    if (nextPeriodId) {
      await loadSummary(nextPeriodId);
    } else {
      setSummary(null);
    }
  }

  async function loadSummary(periodId: string) {
    const response = await fetch(`/api/budget/periods/${periodId}`, {
      credentials: 'include',
    });
    if (!response.ok) {
      setError('Could not load the budget period.');
      return;
    }
    setSummary((await response.json()) as PeriodSummary);
  }

  useEffect(() => {
    void load();
    function refresh() {
      void load();
    }
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => window.removeEventListener('monvra:ledger-changed', refresh);
  }, []);

  async function onCreatePeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    const startOn = String(form.get('startOn') ?? '');
    const endOn = String(form.get('endOn') ?? '');
    setPending(true);
    try {
      const response = await fetch('/api/budget/periods', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ startOn, endOn }),
      });
      if (!response.ok) {
        setError('Could not create the budget period.');
        return;
      }
      const created = (await response.json()) as BudgetPeriod;
      setSelectedPeriodId(created.id);
      await load();
    } catch {
      setError('Could not create the budget period.');
    } finally {
      setPending(false);
    }
  }

  async function onCreateEnvelope(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get('name') ?? '');
    const categoryId = String(form.get('categoryId') ?? '');
    setPending(true);
    try {
      const response = await fetch('/api/budget/envelopes', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          ...(categoryId ? { categoryId } : {}),
        }),
      });
      if (!response.ok) {
        setError('Could not create the envelope.');
        return;
      }
      formElement.reset();
      await load();
    } catch {
      setError('Could not create the envelope.');
    } finally {
      setPending(false);
    }
  }

  async function onAllocate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!selectedPeriod) {
      return;
    }
    const form = new FormData(event.currentTarget);
    const envelopeId = String(form.get('envelopeId') ?? '');
    const allocatedMinor = parseAllocationMajor(
      String(form.get('amount') ?? ''),
      selectedMinorUnit,
    );
    if (!envelopeId || allocatedMinor === null) {
      setError('Enter an envelope and an integer allocation amount.');
      return;
    }
    setPending(true);
    try {
      const response = await fetch('/api/budget/allocations', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          periodId: selectedPeriod.id,
          envelopeId,
          allocatedMinor,
        }),
      });
      if (!response.ok) {
        setError('Could not allocate that amount.');
        return;
      }
      await loadSummary(selectedPeriod.id);
    } catch {
      setError('Could not allocate that amount.');
    } finally {
      setPending(false);
    }
  }

  async function onTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!selectedPeriod) {
      return;
    }
    const form = new FormData(event.currentTarget);
    const fromEnvelopeId = String(form.get('fromEnvelopeId') ?? '');
    const toEnvelopeId = String(form.get('toEnvelopeId') ?? '');
    const amountMinor = parseAllocationMajor(
      String(form.get('amount') ?? ''),
      selectedMinorUnit,
    );
    if (
      !fromEnvelopeId ||
      !toEnvelopeId ||
      amountMinor === null ||
      amountMinor <= 0
    ) {
      setError('Enter two envelopes and a transfer amount.');
      return;
    }
    setPending(true);
    try {
      const response = await fetch('/api/budget/transfers', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          periodId: selectedPeriod.id,
          fromEnvelopeId,
          toEnvelopeId,
          amountMinor,
        }),
      });
      if (!response.ok) {
        setError('Could not move that amount.');
        return;
      }
      await loadSummary(selectedPeriod.id);
    } catch {
      setError('Could not move that amount.');
    } finally {
      setPending(false);
    }
  }

  async function onCreateTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get('name') ?? '');
    setPending(true);
    try {
      const response = await fetch('/api/budget/tags', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        setError('Could not create the tag.');
        return;
      }
      formElement.reset();
      await load();
    } catch {
      setError('Could not create the tag.');
    } finally {
      setPending(false);
    }
  }

  async function onCreateWatchlist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get('name') ?? '');
    const tagId = String(form.get('tagId') ?? '');
    const categoryId = String(form.get('categoryId') ?? '');
    const periodAmountMinor = parseAllocationMajor(
      String(form.get('periodAmount') ?? ''),
      selectedMinorUnit,
    );
    if (!tagId && !categoryId) {
      setError('Choose a tag or category for the watchlist.');
      return;
    }
    setPending(true);
    try {
      const response = await fetch('/api/budget/watchlists', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          ...(tagId ? { tagId } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(periodAmountMinor !== null ? { periodAmountMinor } : {}),
        }),
      });
      if (!response.ok) {
        setError('Could not create the watchlist.');
        return;
      }
      formElement.reset();
      if (selectedPeriod) {
        await loadSummary(selectedPeriod.id);
      }
    } catch {
      setError('Could not create the watchlist.');
    } finally {
      setPending(false);
    }
  }

  async function onClosePeriod() {
    if (!selectedPeriod) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        `/api/budget/periods/${selectedPeriod.id}/close`,
        {
          method: 'POST',
          credentials: 'include',
        },
      );
      if (!response.ok) {
        setError('Could not close the budget period.');
        return;
      }
      await load();
    } catch {
      setError('Could not close the budget period.');
    } finally {
      setPending(false);
    }
  }

  function money(amountMinor: number, currency: string): string {
    return `${formatMinor(amountMinor, minorUnits.get(currency) ?? 2)} ${currency}`;
  }

  return (
    <section
      id="budgets"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Budgets</h2>
      <p className="mt-2 max-w-xl text-muted">
        Allocate posted income into envelopes. Allocations do not change account
        balances. Spent and remaining follow posted ledger rows.
      </p>
      {error ? (
        <p className="mt-4 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}
      {periods && periods.length === 0 ? (
        <p className="mt-4 text-muted">No budget periods yet.</p>
      ) : null}
      {periods && !readOnly ? (
        <form
          className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
          onSubmit={onCreatePeriod}
        >
          <Input
            id="budget-start"
            name="startOn"
            label="Period start"
            type="date"
          />
          <Input id="budget-end" name="endOn" label="Period end" type="date" />
          <div className="md:col-span-2">
            <Button type="submit" disabled={pending}>
              Create period
            </Button>
          </div>
        </form>
      ) : null}
      {periods && periods.length > 0 ? (
        <label
          className="mt-6 flex max-w-xl flex-col gap-2 text-sm text-ink"
          htmlFor="budget-period"
        >
          Budget period
          <select
            id="budget-period"
            className={selectClass}
            value={selectedPeriod?.id ?? ''}
            onChange={(event) => {
              setSelectedPeriodId(event.target.value);
              void loadSummary(event.target.value);
            }}
          >
            {periods.map((period) => (
              <option key={period.id} value={period.id}>
                {period.startOn} to {period.endOn} · {period.currency} ·{' '}
                {period.status}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {categories && !readOnly ? (
        <form
          className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
          onSubmit={onCreateEnvelope}
        >
          <Input id="envelope-name" name="name" label="Envelope name" />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="envelope-category"
          >
            Envelope category
            <select
              id="envelope-category"
              name="categoryId"
              className={selectClass}
              defaultValue=""
            >
              <option value="">No category</option>
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <div className="md:col-span-2">
            <Button type="submit" disabled={pending}>
              Create envelope
            </Button>
          </div>
        </form>
      ) : null}
      {readOnly ? null : (
        <form
          className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
          onSubmit={onCreateTag}
        >
          <Input id="tag-name" name="name" label="Tag name" />
          <div className="md:col-span-2">
            <Button type="submit" disabled={pending}>
              Create tag
            </Button>
          </div>
        </form>
      )}
      {tags.length > 0 ? (
        <p className="mt-3 text-sm text-muted">
          Tags: {tags.map((tag) => tag.name).join(', ')}
        </p>
      ) : null}
      {summary && selectedPeriod && !readOnly ? (
        <form
          className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
          onSubmit={onCreateWatchlist}
        >
          <Input id="watchlist-name" name="name" label="Watchlist name" />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="watchlist-tag"
          >
            Watchlist tag
            <select
              id="watchlist-tag"
              name="tagId"
              className={selectClass}
              defaultValue=""
            >
              <option value="">No tag</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </label>
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="watchlist-category"
          >
            Watchlist category
            <select
              id="watchlist-category"
              name="categoryId"
              className={selectClass}
              defaultValue=""
            >
              <option value="">No category</option>
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <Input
            id="watchlist-amount"
            name="periodAmount"
            label="Watchlist period amount"
            inputMode="decimal"
          />
          <div className="md:col-span-2">
            <Button type="submit" disabled={pending}>
              Create watchlist
            </Button>
          </div>
        </form>
      ) : null}
      {summary && selectedPeriod ? (
        <>
          {readOnly ? null : (
            <form
              className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
              onSubmit={onAllocate}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="allocate-envelope"
              >
                Allocate envelope
                <select
                  id="allocate-envelope"
                  name="envelopeId"
                  className={selectClass}
                  defaultValue=""
                >
                  <option value="">Choose an envelope</option>
                  {(envelopes ?? []).map((envelope) => (
                    <option key={envelope.id} value={envelope.id}>
                      {envelope.name}
                    </option>
                  ))}
                </select>
              </label>
              <Input
                id="allocation-amount"
                name="amount"
                label="Allocation amount"
                inputMode="decimal"
              />
              <div className="md:col-span-2">
                <Button
                  type="submit"
                  disabled={pending || selectedPeriod.status !== 'open'}
                >
                  Allocate
                </Button>
              </div>
            </form>
          )}
          {(envelopes ?? []).length >= 2 && !readOnly ? (
            <form
              className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
              onSubmit={onTransfer}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="transfer-from"
              >
                Move from envelope
                <select
                  id="transfer-from"
                  name="fromEnvelopeId"
                  className={selectClass}
                  defaultValue=""
                >
                  <option value="">Choose an envelope</option>
                  {(envelopes ?? []).map((envelope) => (
                    <option key={envelope.id} value={envelope.id}>
                      {envelope.name}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="transfer-to"
              >
                Move to envelope
                <select
                  id="transfer-to"
                  name="toEnvelopeId"
                  className={selectClass}
                  defaultValue=""
                >
                  <option value="">Choose an envelope</option>
                  {(envelopes ?? []).map((envelope) => (
                    <option key={envelope.id} value={envelope.id}>
                      {envelope.name}
                    </option>
                  ))}
                </select>
              </label>
              <Input
                id="transfer-amount"
                name="amount"
                label="Move amount"
                inputMode="decimal"
              />
              <div className="md:col-span-2">
                <Button
                  type="submit"
                  disabled={pending || selectedPeriod.status !== 'open'}
                >
                  Move amount
                </Button>
              </div>
            </form>
          ) : null}
          <dl className="mt-6 grid gap-2 text-sm text-ink">
            <div>
              <dt className="text-muted">Posted income</dt>
              <dd>
                Posted income{' '}
                {money(summary.postedIncomeMinor, selectedPeriod.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Available to allocate</dt>
              <dd>
                Available to allocate{' '}
                {money(
                  summary.availableToAllocateMinor,
                  selectedPeriod.currency,
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Uncategorised spent</dt>
              <dd>
                Uncategorised spent{' '}
                {money(
                  summary.uncategorisedSpentMinor,
                  selectedPeriod.currency,
                )}
              </dd>
            </div>
          </dl>
          {summary.envelopes.length === 0 ? (
            <p className="mt-4 text-muted">No envelopes yet.</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {summary.envelopes.map((envelope) => (
                <li
                  key={envelope.id}
                  className="border-t border-line pt-3 text-sm"
                >
                  <p className="font-medium text-ink">{envelope.name}</p>
                  <p className="text-muted">
                    Allocated{' '}
                    {money(envelope.allocatedMinor, selectedPeriod.currency)}
                    {' · '}
                    Spent {money(envelope.spentMinor, selectedPeriod.currency)}
                    {' · '}
                    Remaining{' '}
                    {money(envelope.availableMinor, selectedPeriod.currency)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {summary.alerts.length > 0 ? (
            <div role="status" className="mt-4">
              <ul className="flex flex-col gap-2">
                {summary.alerts.map((alert, index) => (
                  <li
                    key={`${alert.kind}-${index}`}
                    className="text-sm text-ink"
                  >
                    {alert.kind === 'envelope_overspend'
                      ? 'Envelope overspend'
                      : 'Watchlist breach'}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {summary.watchlists.length > 0 ? (
            <ul className="mt-6 flex flex-col gap-3">
              {summary.watchlists.map((watchlist) => (
                <li
                  key={watchlist.id}
                  className="border-t border-line pt-3 text-sm"
                >
                  <p className="font-medium text-ink">{watchlist.name}</p>
                  <p className="text-muted">
                    Period total{' '}
                    {money(watchlist.totalMinor, selectedPeriod.currency)}
                  </p>
                  {watchlist.matches.map((match) => (
                    <p key={match.transactionId} className="text-muted">
                      {match.payee} ·{' '}
                      {money(match.amountMinor, selectedPeriod.currency)}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          ) : null}
          {summary.unconverted.length > 0 ? (
            <p className="mt-4 text-sm text-ink">
              {summary.unconverted.length} posted amount
              {summary.unconverted.length === 1 ? '' : 's'} could not convert
              because no FX snapshot is stored.
            </p>
          ) : null}
          <section className="mt-6" aria-labelledby="safe-to-spend-heading">
            <h3
              id="safe-to-spend-heading"
              className="font-serif text-xl text-ink"
            >
              Safe to spend
            </h3>
            <ul className="mt-3 flex flex-col gap-1 text-sm text-ink">
              <li>
                Posted income{' '}
                {money(
                  summary.safeToSpend.postedIncomeMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Allocated{' '}
                {money(
                  summary.safeToSpend.allocatedMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Rollover{' '}
                {money(
                  summary.safeToSpend.rolloverMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Spent{' '}
                {money(summary.safeToSpend.spentMinor, selectedPeriod.currency)}
              </li>
              <li>
                Unallocated{' '}
                {money(
                  summary.safeToSpend.unallocatedMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Reserved in envelopes{' '}
                {money(
                  summary.safeToSpend.reservedMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Unpaid bills{' '}
                {money(
                  fullSafeToSpend?.unpaidBillsMinor ??
                    summary.safeToSpend.planningCommitmentsMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Planning commitments{' '}
                {money(
                  fullSafeToSpend?.planningCommitmentsMinor ??
                    summary.safeToSpend.planningCommitmentsMinor,
                  selectedPeriod.currency,
                )}
              </li>
              <li>
                Safe to spend{' '}
                {money(
                  fullSafeToSpend?.safeToSpendMinor ??
                    summary.safeToSpend.safeToSpendMinor,
                  selectedPeriod.currency,
                )}
              </li>
            </ul>
            <p className="mt-3 max-w-xl text-sm text-muted">
              Full safe-to-spend subtracts unpaid bills, loan payments, and
              planned goal contributions that are not already reserved in a
              linked envelope.
            </p>
          </section>
          {selectedPeriod.status === 'open' && !readOnly ? (
            <Button
              className="mt-6"
              variant="outline"
              disabled={pending}
              onClick={() => void onClosePeriod()}
            >
              Close period
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
