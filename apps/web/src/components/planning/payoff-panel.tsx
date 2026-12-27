import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor, parseMajorToMinor } from '../ledger/money';

type Loan = {
  id: string;
  name: string;
  remainingPrincipalMinor: number;
  paymentMinor: number;
  currency: string;
};

type CardAccount = {
  id: string;
  name: string;
  kind: string;
  currency: string;
  balanceMinor: number;
};

type PayoffPlan = {
  payoffOn: string;
  totalInterestMinor: number;
};

type PayoffResult = {
  extraMinor: number;
  currency: string;
  snowball: PayoffPlan;
  avalanche: PayoffPlan;
};

function money(amountMinor: number, currency: string): string {
  return `${formatMinor(amountMinor, 2)} ${currency}`;
}

function parseNonNegativeMajor(value: string): number | null {
  if (value.trim() === '0' || value.trim() === '0.00') {
    return 0;
  }
  return parseMajorToMinor(value, 2);
}

function parseRate(value: string): {
  rateNumerator: number;
  rateDenominator: number;
} | null {
  const rateMatch = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value.trim());
  if (!rateMatch) {
    return null;
  }
  const fraction = rateMatch[2] ?? '';
  const denominator = 10 ** fraction.length;
  return {
    rateNumerator: Number(`${rateMatch[1]}${fraction}`),
    rateDenominator: denominator * 100,
  };
}

export function PayoffPanel({
  readOnly = false,
  refreshKey = 0,
}: {
  readOnly?: boolean;
  refreshKey?: number;
}) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [cards, setCards] = useState<CardAccount[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PayoffResult | null>(null);

  async function load() {
    const [loansResponse, accountsResponse] = await Promise.all([
      fetch('/api/planning/loans', { credentials: 'include' }),
      fetch('/api/ledger/accounts', { credentials: 'include' }),
    ]);
    if (loansResponse.ok) {
      const body = (await loansResponse.json()) as { loans: Loan[] };
      setLoans(body.loans.filter((loan) => loan.remainingPrincipalMinor > 0));
    } else {
      setLoans([]);
    }
    if (accountsResponse.ok) {
      const body = (await accountsResponse.json()) as {
        accounts: CardAccount[];
      };
      setCards(
        body.accounts.filter(
          (account) =>
            account.kind === 'credit_card' && account.balanceMinor > 0,
        ),
      );
    } else {
      setCards([]);
    }
    setLoaded(true);
  }

  useEffect(() => {
    void load();
    const refresh = () => {
      void load();
    };
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => window.removeEventListener('monvra:ledger-changed', refresh);
  }, [refreshKey]);

  async function onSaveTerms(
    event: FormEvent<HTMLFormElement>,
    card: CardAccount,
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rate = parseRate(String(form.get('rate') ?? ''));
    const minimum = parseMajorToMinor(String(form.get('minimum') ?? ''), 2);
    const nextDueOn = String(form.get('nextDueOn') ?? '');
    if (!rate || minimum == null || !nextDueOn) {
      setError('Card payoff terms must use integer rates and minor units.');
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/planning/payoff/cards/${card.id}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          rateNumerator: rate.rateNumerator,
          rateDenominator: rate.rateDenominator,
          minimumPaymentMinor: minimum,
          nextDueOn,
        }),
      });
      if (!response.ok) {
        setError('Could not save card payoff terms.');
        return;
      }
    } catch {
      setError('Could not save card payoff terms.');
    } finally {
      setPending(false);
    }
  }

  async function onRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const extra = parseNonNegativeMajor(String(form.get('extra') ?? '0'));
    if (extra == null) {
      setError('Extra amount must use currency minor units.');
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/planning/payoff?extraMinor=${extra}`, {
        credentials: 'include',
      });
      if (!response.ok) {
        setResult(null);
        setError('Could not run the payoff planner.');
        return;
      }
      setResult((await response.json()) as PayoffResult);
    } catch {
      setResult(null);
      setError('Could not run the payoff planner.');
    } finally {
      setPending(false);
    }
  }

  const empty = loaded && loans.length === 0 && cards.length === 0;

  return (
    <section className="mt-8" aria-labelledby="planning-payoff-heading">
      <h3 id="planning-payoff-heading" className="font-serif text-xl text-ink">
        Loan payoff
      </h3>
      <p className="mt-2 max-w-xl text-sm text-muted">
        Compare snowball and avalanche plans for outstanding loans and cards. A
        planner run does not change posted balances or remaining principal.
        Figures are informational calculations, not advice.
      </p>
      {error ? (
        <p className="mt-4 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}
      {empty ? (
        <p className="mt-4 text-muted">No outstanding loans or cards yet.</p>
      ) : null}
      {cards.map((card) => (
        <div key={card.id} className="mt-4">
          <p className="text-sm text-ink">
            {card.name} · remaining {money(card.balanceMinor, card.currency)}
          </p>
          {readOnly ? null : (
            <form
              className="mt-3 grid gap-3"
              onSubmit={(event) => void onSaveTerms(event, card)}
            >
              <Input
                id={`card-rate-${card.id}`}
                name="rate"
                label={`${card.name} annual interest percent`}
                inputMode="decimal"
                required
              />
              <Input
                id={`card-minimum-${card.id}`}
                name="minimum"
                label={`${card.name} minimum payment`}
                inputMode="decimal"
                required
              />
              <Input
                id={`card-due-${card.id}`}
                name="nextDueOn"
                label={`${card.name} next due`}
                type="date"
                required
              />
              <Button type="submit" disabled={pending}>
                Save {card.name} terms
              </Button>
            </form>
          )}
        </div>
      ))}
      {empty ? null : (
        <form
          className="mt-4 grid gap-3"
          onSubmit={(event) => void onRun(event)}
        >
          <Input
            id="payoff-extra"
            name="extra"
            label="Monthly extra"
            inputMode="decimal"
            defaultValue="0.00"
            required
          />
          <Button type="submit" disabled={pending}>
            Run payoff planner
          </Button>
        </form>
      )}
      {result ? (
        <div className="mt-4 flex flex-col gap-2 text-sm text-ink">
          <p>
            Snowball · payoff {result.snowball.payoffOn} · interest{' '}
            {money(result.snowball.totalInterestMinor, result.currency)}
          </p>
          <p>
            Avalanche · payoff {result.avalanche.payoffOn} · interest{' '}
            {money(result.avalanche.totalInterestMinor, result.currency)}
          </p>
        </div>
      ) : null}
    </section>
  );
}
