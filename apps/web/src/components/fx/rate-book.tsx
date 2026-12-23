import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type CurrencyOption = {
  code: string;
  name: string;
  minorUnit: number;
};

type StoredRate = {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  numerator: number;
  denominator: number;
  source: string;
  effectiveOn: string;
};

const HIGHLIGHTED = ['LKR', 'USD', 'EUR', 'GBP', 'AUD'];

function formatRate(numerator: number, denominator: number): string {
  if (denominator === 1) {
    return String(numerator);
  }
  const whole = Math.trunc(numerator / denominator);
  let remainder = numerator % denominator;
  if (remainder === 0) {
    return String(whole);
  }
  let fraction = '';
  for (let i = 0; i < 12 && remainder !== 0; i += 1) {
    remainder *= 10;
    fraction += String(Math.trunc(remainder / denominator));
    remainder %= denominator;
  }
  return `${whole}.${fraction.replace(/0+$/, '')}`;
}

function sortCurrencies(currencies: CurrencyOption[]): CurrencyOption[] {
  return [...currencies].sort((left, right) => {
    const leftRank = HIGHLIGHTED.indexOf(left.code);
    const rightRank = HIGHLIGHTED.indexOf(right.code);
    if (leftRank !== -1 || rightRank !== -1) {
      return (
        (leftRank === -1 ? 99 : leftRank) - (rightRank === -1 ? 99 : rightRank)
      );
    }
    return left.code.localeCompare(right.code);
  });
}

export function RateBook() {
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [rates, setRates] = useState<StoredRate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function load() {
    const [currencyResponse, rateResponse] = await Promise.all([
      fetch('/api/currencies', { credentials: 'include' }),
      fetch('/api/fx/rates', { credentials: 'include' }),
    ]);
    if (!currencyResponse.ok || !rateResponse.ok) {
      setError('Could not load the rate book.');
      return;
    }
    const currencyPayload = (await currencyResponse.json()) as {
      currencies: CurrencyOption[];
    };
    const ratePayload = (await rateResponse.json()) as { rates: StoredRate[] };
    setCurrencies(sortCurrencies(currencyPayload.currencies));
    setRates(ratePayload.rates);
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setPending(true);
    try {
      const response = await fetch('/api/fx/rates', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseCurrency: String(form.get('baseCurrency') ?? ''),
          quoteCurrency: String(form.get('quoteCurrency') ?? ''),
          rate: String(form.get('rate') ?? '').trim(),
          effectiveOn: String(form.get('effectiveOn') ?? ''),
        }),
      });
      if (!response.ok) {
        setError('Could not save the rate. Check the values and try again.');
        return;
      }
      formElement.reset();
      await load();
    } catch {
      setError('Could not save the rate. Check the values and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Rate book</h2>
      <p className="mt-2 max-w-xl text-muted">
        Record the rates you actually use. Monvra does not fetch market rates.
        Later corrections add a new history row.
      </p>
      {rates ? (
        <>
          <form
            className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
            onSubmit={onSubmit}
          >
            <label
              className="flex flex-col gap-2 text-sm text-ink"
              htmlFor="rate-base"
            >
              Base currency
              <select
                id="rate-base"
                name="baseCurrency"
                className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
                defaultValue="USD"
              >
                {currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.code} — {currency.name}
                  </option>
                ))}
              </select>
            </label>
            <label
              className="flex flex-col gap-2 text-sm text-ink"
              htmlFor="rate-quote"
            >
              Quote currency
              <select
                id="rate-quote"
                name="quoteCurrency"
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
            <Input
              id="rate-value"
              name="rate"
              label="Rate"
              inputMode="decimal"
            />
            <Input
              id="rate-date"
              name="effectiveOn"
              label="Effective date"
              type="date"
            />
            <div className="md:col-span-2">
              <Button type="submit" disabled={pending}>
                {pending ? 'Saving rate' : 'Save rate'}
              </Button>
            </div>
          </form>
          {rates.length === 0 ? (
            <p className="mt-6 text-sm text-muted">No rates recorded yet.</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {rates.map((rate) => (
                <li key={rate.id} className="border-t border-line pt-3 text-sm">
                  <p className="font-medium text-ink">
                    {rate.baseCurrency}/{rate.quoteCurrency}{' '}
                    {formatRate(rate.numerator, rate.denominator)}
                  </p>
                  <p className="text-muted">
                    {rate.source} · {rate.effectiveOn}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : error ? null : (
        <p className="mt-4 text-sm text-muted">Loading rate book</p>
      )}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </section>
  );
}
