import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type Preferences = {
  name: string;
  locale: 'en';
  timeZone: string;
  primaryCurrency: string;
};

type CurrencyOption = {
  code: string;
  name: string;
};

export function PreferenceSettings() {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);

  useEffect(() => {
    async function loadPreferences() {
      const [preferenceResponse, currencyResponse] = await Promise.all([
        fetch('/api/preferences', { credentials: 'include' }),
        fetch('/api/currencies', { credentials: 'include' }),
      ]);
      if (!preferenceResponse.ok) {
        setError('Could not load preferences.');
        return;
      }
      setPreferences((await preferenceResponse.json()) as Preferences);
      if (currencyResponse.ok) {
        const payload = (await currencyResponse.json()) as {
          currencies: CurrencyOption[];
        };
        setCurrencies(payload.currencies);
      }
    }

    void loadPreferences();
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const form = new FormData(event.currentTarget);
    const next = {
      name: String(form.get('name') ?? '').trim(),
      locale: 'en' as const,
      timeZone: String(form.get('timeZone') ?? '').trim(),
      primaryCurrency: String(form.get('primaryCurrency') ?? '')
        .trim()
        .toUpperCase(),
    };

    setPending(true);
    try {
      const response = await fetch('/api/preferences', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!response.ok) {
        setError('Could not save preferences. Check the values and try again.');
        return;
      }
      setPreferences((await response.json()) as Preferences);
      setSaved(true);
    } catch {
      setError('Could not save preferences. Check the values and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Preferences</h2>
      <p className="mt-2 max-w-xl text-muted">
        Display name, locale, timezone, and primary currency belong to this
        account. Changing primary currency stores a preference only. It does not
        convert or invent amounts.
      </p>
      {preferences ? (
        <form className="mt-6 flex max-w-md flex-col gap-4" onSubmit={onSubmit}>
          <Input
            id="preference-name"
            name="name"
            label="Display name"
            defaultValue={preferences.name}
            autoComplete="name"
          />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="preference-locale"
          >
            Locale
            <select
              id="preference-locale"
              name="locale"
              className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
              defaultValue={preferences.locale}
            >
              <option value="en">International English</option>
            </select>
          </label>
          <Input
            id="preference-timezone"
            name="timeZone"
            label="Timezone"
            defaultValue={preferences.timeZone}
          />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="preference-currency"
          >
            Primary currency
            <select
              id="preference-currency"
              name="primaryCurrency"
              className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
              defaultValue={preferences.primaryCurrency}
            >
              {(currencies.length > 0
                ? currencies
                : [
                    {
                      code: preferences.primaryCurrency,
                      name: preferences.primaryCurrency,
                    },
                  ]
              ).map((currency) => (
                <option key={currency.code} value={currency.code}>
                  {currency.code} — {currency.name}
                </option>
              ))}
            </select>
          </label>
          {error ? (
            <p role="alert" className="text-sm text-ink">
              {error}
            </p>
          ) : null}
          {saved ? (
            <p role="status" className="text-sm text-ink">
              Preferences saved.
            </p>
          ) : null}
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving preferences' : 'Save preferences'}
          </Button>
        </form>
      ) : error ? (
        <p role="alert" className="mt-4 text-sm text-ink">
          {error}
        </p>
      ) : (
        <p className="mt-4 text-sm text-muted">Loading preferences</p>
      )}
    </section>
  );
}
