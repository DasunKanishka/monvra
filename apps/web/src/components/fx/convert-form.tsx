import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type CurrencyOption = {
  code: string;
  name: string;
  minorUnit: number;
};

type Snapshot = {
  original: { amountMinor: number; currency: string };
  converted: { amountMinor: number; currency: string };
  source: string;
  effectiveOn: string;
};

function parseMajorToMinor(value: string, minorUnit: number): number | null {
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
  return Number.isSafeInteger(minor) ? minor : null;
}

function formatMinor(amountMinor: number, minorUnit: number): string {
  const sign = amountMinor < 0 ? '-' : '';
  const absolute = Math.abs(amountMinor);
  if (minorUnit === 0) {
    return `${sign}${absolute}`;
  }
  const scale = 10 ** minorUnit;
  const whole = Math.trunc(absolute / scale);
  const fraction = String(absolute % scale).padStart(minorUnit, '0');
  return `${sign}${whole}.${fraction}`;
}

export function ConvertForm() {
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    async function load() {
      const response = await fetch('/api/currencies', {
        credentials: 'include',
      });
      if (!response.ok) {
        setError('Could not load currencies.');
        return;
      }
      const payload = (await response.json()) as {
        currencies: CurrencyOption[];
      };
      setCurrencies(payload.currencies);
    }
    void load();
  }, []);

  function exponentFor(code: string): number {
    return (
      currencies.find((currency) => currency.code === code)?.minorUnit ?? 2
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);
    const form = new FormData(event.currentTarget);
    const currency = String(form.get('currency') ?? '');
    const targetCurrency = String(form.get('targetCurrency') ?? '');
    const amountMinor = parseMajorToMinor(
      String(form.get('amount') ?? ''),
      exponentFor(currency),
    );
    if (amountMinor === null) {
      setError('Enter an amount that matches the currency minor units.');
      return;
    }
    const overrideRate = String(form.get('overrideRate') ?? '').trim();
    setPending(true);
    try {
      const response = await fetch('/api/fx/convert', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amountMinor,
          currency,
          targetCurrency,
          effectiveOn: String(form.get('effectiveOn') ?? ''),
          ...(overrideRate ? { overrideRate } : {}),
        }),
      });
      if (!response.ok) {
        const payload = (await response.json()) as {
          error?: { message?: string };
        };
        setError(payload.error?.message ?? 'No usable exchange rate');
        return;
      }
      setResult((await response.json()) as Snapshot);
    } catch {
      setError('Could not convert the amount.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Convert</h2>
      <p className="mt-2 max-w-xl text-muted">
        Conversion keeps the original amount. A missing rate does not invent a
        result.
      </p>
      {currencies.length === 0 ? (
        error ? null : (
          <p className="mt-4 text-sm text-muted">Loading currencies</p>
        )
      ) : (
        <form
          className="mt-6 grid max-w-xl gap-4 md:grid-cols-2"
          onSubmit={onSubmit}
        >
          <Input
            id="convert-amount"
            name="amount"
            label="Amount"
            inputMode="decimal"
          />
          <Input
            id="convert-date"
            name="effectiveOn"
            label="Effective date"
            type="date"
          />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="convert-from"
          >
            From currency
            <select
              id="convert-from"
              name="currency"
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
            htmlFor="convert-to"
          >
            To currency
            <select
              id="convert-to"
              name="targetCurrency"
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
            id="convert-override"
            name="overrideRate"
            label="One-off override rate"
            inputMode="decimal"
          />
          <div className="md:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? 'Converting' : 'Convert'}
            </Button>
          </div>
        </form>
      )}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-ink">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="mt-4 text-sm text-ink">
          <p>
            {formatMinor(
              result.original.amountMinor,
              exponentFor(result.original.currency),
            )}{' '}
            {result.original.currency}
          </p>
          <p>
            {formatMinor(
              result.converted.amountMinor,
              exponentFor(result.converted.currency),
            )}{' '}
            {result.converted.currency}
          </p>
          <p className="text-muted">
            {result.source} · {result.effectiveOn}
          </p>
        </div>
      ) : null}
    </section>
  );
}
