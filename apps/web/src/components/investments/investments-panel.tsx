import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { WriteGuard } from '../ui/write-guard';
import { formatMinor, parseMajorToMinor } from '../ledger/money';

type Account = {
  id: string;
  name: string;
  kind: string;
  currency: string;
};

type Portfolio = {
  id: string;
  name: string;
  quoteCurrency: string;
  settlementAccountId: string;
};

type Security = {
  id: string;
  name: string;
  ticker: string | null;
  quoteCurrency: string;
};

type Holding = {
  securityId: string;
  remainingQuantityScale: number;
  remainingCostMinor: number;
  status: string;
  currency?: string;
  marketValueMinor?: number;
  unrealisedGainMinor?: number;
  converted?: {
    status: string;
    amountMinor?: number;
    currency?: string;
  } | null;
};

type HoldingsResponse = {
  settlementCashMinor: number;
  holdings: Holding[];
  allocation: {
    valuedTotalMinor: number;
    rows: Array<{ securityId: string; status: string; allocationBps?: number }>;
  };
};

type ReturnsResponse = {
  twr: { status: string; returnBps?: number };
  mwr: { status: string; returnBps?: number };
};

function money(amountMinor: number, currency: string): string {
  return `${formatMinor(amountMinor, 2)} ${currency}`;
}

function quantityLabel(scale: number): string {
  const whole = Math.trunc(scale / 1_000_000);
  const fraction = String(scale % 1_000_000)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function InvestmentsPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [currency, setCurrency] = useState('LKR');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [portfolios, setPortfolios] = useState<Portfolio[] | null>(null);
  const [securities, setSecurities] = useState<Security[]>([]);
  const [holdings, setHoldings] = useState<HoldingsResponse | null>(null);
  const [returns, setReturns] = useState<ReturnsResponse | null>(null);
  const [benchmarks, setBenchmarks] = useState<
    Array<{
      id: string;
      name: string;
      comparison: { status: string; changeBps?: number };
    }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<
    Array<{
      ticker: string;
      effectiveOn: string;
      price: string;
      status: string;
    }>
  >([]);

  const activePortfolio = portfolios?.[0] ?? null;

  async function load() {
    const [
      accountsResponse,
      portfoliosResponse,
      securitiesResponse,
      benchmarksResponse,
      preferencesResponse,
    ] = await Promise.all([
      fetch('/api/ledger/accounts', { credentials: 'include' }),
      fetch('/api/investments/portfolios', { credentials: 'include' }),
      fetch('/api/investments/securities', { credentials: 'include' }),
      fetch('/api/investments/benchmarks', { credentials: 'include' }),
      fetch('/api/preferences', { credentials: 'include' }),
    ]);
    if (!portfoliosResponse.ok || !securitiesResponse.ok) {
      setError('Could not load investments.');
      return;
    }
    if (accountsResponse.ok) {
      const body = (await accountsResponse.json()) as { accounts: Account[] };
      setAccounts(
        body.accounts.filter(
          (account) => account.kind === 'cash' || account.kind === 'bank',
        ),
      );
    }
    const portfoliosBody = (await portfoliosResponse.json()) as {
      portfolios: Portfolio[];
    };
    const securitiesBody = (await securitiesResponse.json()) as {
      securities: Security[];
    };
    setPortfolios(portfoliosBody.portfolios);
    setSecurities(securitiesBody.securities);
    if (benchmarksResponse.ok) {
      const body = (await benchmarksResponse.json()) as {
        benchmarks: Array<{
          id: string;
          name: string;
          comparison: { status: string; changeBps?: number };
        }>;
      };
      setBenchmarks(body.benchmarks);
    }
    if (preferencesResponse.ok) {
      const preferences = (await preferencesResponse.json()) as {
        primaryCurrency?: string;
      };
      if (preferences.primaryCurrency) {
        setCurrency(preferences.primaryCurrency);
      }
    }
    const portfolioId = portfoliosBody.portfolios[0]?.id;
    if (!portfolioId) {
      setHoldings(null);
      setReturns(null);
      return;
    }
    const [holdingsResponse, returnsResponse] = await Promise.all([
      fetch(`/api/investments/holdings?portfolioId=${portfolioId}`, {
        credentials: 'include',
      }),
      fetch(`/api/investments/returns?portfolioId=${portfolioId}`, {
        credentials: 'include',
      }),
    ]);
    if (holdingsResponse.ok) {
      setHoldings((await holdingsResponse.json()) as HoldingsResponse);
    }
    if (returnsResponse.ok) {
      setReturns((await returnsResponse.json()) as ReturnsResponse);
    }
  }

  useEffect(() => {
    void load();
    const refresh = () => {
      void load();
    };
    window.addEventListener('hashchange', refresh);
    return () => {
      window.removeEventListener('hashchange', refresh);
    };
  }, []);

  async function postJson(url: string, body: unknown) {
    setPending(true);
    setError(null);
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    setPending(false);
    if (!response.ok) {
      const payload = (await response.json()) as { message?: string };
      setError(payload.message ?? 'Could not save investments.');
      return false;
    }
    window.dispatchEvent(new Event('monvra:ledger-changed'));
    await load();
    return true;
  }

  async function createPortfolio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ok = await postJson('/api/investments/portfolios', {
      name: String(form.get('portfolioName') ?? ''),
      settlementAccountId: String(form.get('settlementAccountId') ?? ''),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function createSecurity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ticker = String(form.get('ticker') ?? '').trim();
    const ok = await postJson('/api/investments/securities', {
      name: String(form.get('securityName') ?? ''),
      ...(ticker ? { ticker } : {}),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function recordBuy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePortfolio) {
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const amount = parseMajorToMinor(String(form.get('buyAmount') ?? ''), 2);
    if (amount === null) {
      setError('Buy amount must use integer minor units.');
      return;
    }
    const ok = await postJson('/api/investments/trades', {
      portfolioId: activePortfolio.id,
      securityId: String(form.get('buySecurityId') ?? ''),
      kind: 'buy',
      tradeOn: String(form.get('buyDate') ?? ''),
      quantity: String(form.get('buyQuantity') ?? ''),
      cashAmountMinor: amount,
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function recordPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ok = await postJson('/api/investments/prices', {
      securityId: String(form.get('priceSecurityId') ?? ''),
      price: String(form.get('unitPrice') ?? ''),
      effectiveOn: String(form.get('priceDate') ?? ''),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function previewCsv(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch('/api/investments/prices/preview', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ csv: csvText }),
    });
    setPending(false);
    if (!response.ok) {
      const payload = (await response.json()) as { message?: string };
      setError(payload.message ?? 'Could not preview the price CSV.');
      return;
    }
    const body = (await response.json()) as {
      rows: Array<{
        ticker: string;
        effectiveOn: string;
        price: string;
        status: string;
      }>;
    };
    setCsvPreview(body.rows);
  }

  async function commitCsv() {
    const ok = await postJson('/api/investments/prices/commit', {
      csv: csvText,
    });
    if (ok) {
      setCsvText('');
      setCsvPreview([]);
    }
  }

  async function createBenchmark(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const startValue = Number(form.get('benchmarkStartValue'));
    const endValue = Number(form.get('benchmarkEndValue'));
    if (!Number.isInteger(startValue) || !Number.isInteger(endValue)) {
      setError('Benchmark values must be positive integers.');
      return;
    }
    const ok = await postJson('/api/investments/benchmarks', {
      name: String(form.get('benchmarkName') ?? ''),
      points: [
        {
          effectiveOn: String(form.get('benchmarkStartOn') ?? ''),
          value: startValue,
        },
        {
          effectiveOn: String(form.get('benchmarkEndOn') ?? ''),
          value: endValue,
        },
      ],
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function recordTrade(
    event: FormEvent<HTMLFormElement>,
    kind: 'sell' | 'dividend' | 'fee' | 'split',
  ) {
    event.preventDefault();
    if (!activePortfolio) {
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const amountRaw = String(form.get(`${kind}Amount`) ?? '');
    const amount = kind === 'split' ? 0 : parseMajorToMinor(amountRaw, 2);
    if (kind !== 'split' && amount === null) {
      setError('Amount must use integer minor units.');
      return;
    }
    const securityId = String(form.get(`${kind}SecurityId`) ?? '');
    const quantity = String(form.get(`${kind}Quantity`) ?? '');
    const ok = await postJson('/api/investments/trades', {
      portfolioId: activePortfolio.id,
      kind,
      tradeOn: String(form.get(`${kind}Date`) ?? ''),
      cashAmountMinor: amount ?? 0,
      ...(securityId ? { securityId } : {}),
      ...(quantity ? { quantity } : {}),
      ...(kind === 'split'
        ? {
            splitNumerator: Number(form.get('splitNumerator')),
            splitDenominator: Number(form.get('splitDenominator')),
          }
        : {}),
    });
    if (ok) {
      formElement.reset();
    }
  }

  const empty =
    portfolios !== null && portfolios.length === 0 && securities.length === 0;

  return (
    <section id="investments" className="flex flex-col gap-6">
      <div>
        <h2 className="font-serif text-3xl text-ink">Investments</h2>
        <p className="mt-2 max-w-2xl text-muted">
          Record the holdings you actually own. Prices stay user-entered. Market
          value is not posted cash.
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-ink">
          {error}
        </p>
      ) : null}
      {empty ? <p>No portfolios or securities yet.</p> : null}

      <WriteGuard readOnly={readOnly}>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={createPortfolio}>
          <Input
            id="portfolio-name"
            name="portfolioName"
            label="Portfolio name"
          />
          <label className="flex flex-col gap-2 text-sm text-ink">
            Settlement account
            <select
              name="settlementAccountId"
              className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
              required
              onFocus={() => {
                void load();
              }}
            >
              <option value="">Select a cash or bank account</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={pending}>
            Create portfolio
          </Button>
        </form>

        <form className="grid gap-3 md:grid-cols-2" onSubmit={createSecurity}>
          <Input id="security-name" name="securityName" label="Security name" />
          <Input id="security-ticker" name="ticker" label="Ticker" />
          <Button type="submit" disabled={pending}>
            Create security
          </Button>
        </form>

        {activePortfolio ? (
          <>
            <form className="grid gap-3 md:grid-cols-2" onSubmit={recordBuy}>
              <label className="flex flex-col gap-2 text-sm text-ink">
                Buy security
                <select
                  name="buySecurityId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                >
                  <option value="">Select a security</option>
                  {securities.map((security) => (
                    <option key={security.id} value={security.id}>
                      {security.ticker ?? security.name}
                    </option>
                  ))}
                </select>
              </label>
              <Input
                id="buy-quantity"
                name="buyQuantity"
                label="Buy quantity"
              />
              <Input id="buy-amount" name="buyAmount" label="Buy amount" />
              <Input
                id="buy-date"
                name="buyDate"
                label="Buy date"
                type="date"
              />
              <Button type="submit" disabled={pending}>
                Record buy
              </Button>
            </form>

            <form className="grid gap-3 md:grid-cols-2" onSubmit={recordPrice}>
              <label className="flex flex-col gap-2 text-sm text-ink">
                Price security
                <select
                  name="priceSecurityId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                >
                  <option value="">Select a security</option>
                  {securities.map((security) => (
                    <option key={security.id} value={security.id}>
                      {security.ticker ?? security.name}
                    </option>
                  ))}
                </select>
              </label>
              <Input id="unit-price" name="unitPrice" label="Unit price" />
              <Input
                id="price-date"
                name="priceDate"
                label="Price date"
                type="date"
              />
              <Button type="submit" disabled={pending}>
                Record price
              </Button>
            </form>

            <form
              className="grid gap-3"
              onSubmit={(event) => void previewCsv(event)}
            >
              <label className="flex flex-col gap-2 text-sm text-ink">
                Price CSV
                <textarea
                  id="price-csv"
                  name="priceCsv"
                  className="min-h-24 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2"
                  value={csvText}
                  onChange={(event) => setCsvText(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" disabled={pending}>
                  Preview prices
                </Button>
                <Button
                  type="button"
                  disabled={pending || csvPreview.length === 0}
                  onClick={() => void commitCsv()}
                >
                  Commit prices
                </Button>
              </div>
              {csvPreview.length > 0 ? (
                <ul>
                  {csvPreview.map((row) => (
                    <li key={`${row.ticker}-${row.effectiveOn}-${row.price}`}>
                      {row.ticker} · {row.effectiveOn} · {row.price} ·{' '}
                      {row.status}
                    </li>
                  ))}
                </ul>
              ) : null}
            </form>

            {(['sell', 'dividend', 'fee', 'split'] as const).map((kind) => (
              <form
                key={kind}
                className="grid gap-3 md:grid-cols-2"
                onSubmit={(event) => void recordTrade(event, kind)}
              >
                <label className="flex flex-col gap-2 text-sm text-ink">
                  {kind} security
                  <select
                    name={`${kind}SecurityId`}
                    className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  >
                    <option value="">Select a security</option>
                    {securities.map((security) => (
                      <option key={security.id} value={security.id}>
                        {security.ticker ?? security.name}
                      </option>
                    ))}
                  </select>
                </label>
                {kind === 'sell' ? (
                  <Input
                    id="sell-quantity"
                    name="sellQuantity"
                    label="Sell quantity"
                  />
                ) : null}
                {kind !== 'split' ? (
                  <Input
                    id={`${kind}-amount`}
                    name={`${kind}Amount`}
                    label={`${kind} amount`}
                  />
                ) : (
                  <>
                    <Input
                      id="split-numerator"
                      name="splitNumerator"
                      label="Split numerator"
                    />
                    <Input
                      id="split-denominator"
                      name="splitDenominator"
                      label="Split denominator"
                    />
                  </>
                )}
                <Input
                  id={`${kind}-date`}
                  name={`${kind}Date`}
                  label={`${kind} date`}
                  type="date"
                />
                <Button type="submit" disabled={pending}>
                  Record {kind}
                </Button>
              </form>
            ))}
          </>
        ) : null}
      </WriteGuard>

      {holdings ? (
        <div>
          <h3 className="font-medium text-ink">Holdings</h3>
          <p>
            Posted settlement cash:{' '}
            {money(holdings.settlementCashMinor, currency)}
          </p>
          {holdings.holdings.length === 0 ? (
            <p>No holdings yet.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {holdings.holdings.map((holding) => {
                const security = securities.find(
                  (row) => row.id === holding.securityId,
                );
                const allocation = holdings.allocation.rows.find(
                  (row) => row.securityId === holding.securityId,
                );
                const valuedCurrency =
                  holding.converted?.status === 'converted'
                    ? (holding.converted.currency ?? currency)
                    : (holding.currency ?? currency);
                const marketMinor =
                  holding.converted?.status === 'converted'
                    ? (holding.converted.amountMinor ?? 0)
                    : (holding.marketValueMinor ?? 0);
                return (
                  <li key={holding.securityId}>
                    {security?.ticker ?? security?.name ?? 'Holding'} · quantity{' '}
                    {quantityLabel(holding.remainingQuantityScale)} · cost{' '}
                    {money(
                      holding.remainingCostMinor,
                      holding.currency ?? currency,
                    )}
                    {holding.status === 'valued'
                      ? ` · market value ${money(marketMinor, valuedCurrency)} · unrealised ${money(holding.unrealisedGainMinor ?? 0, holding.currency ?? currency)}${
                          holding.converted?.status === 'unconverted'
                            ? ' · unconverted'
                            : allocation?.status === 'valued' &&
                                allocation.allocationBps !== undefined
                              ? ` · allocation ${allocation.allocationBps} bps`
                              : ''
                        }`
                      : ' · unvalued'}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {returns ? (
        <div>
          <h3 className="font-medium text-ink">Returns</h3>
          <p>
            Time-weighted return:{' '}
            {returns.twr.status === 'available'
              ? `${returns.twr.returnBps} bps`
              : 'unavailable'}
          </p>
          <p>
            Money-weighted return:{' '}
            {returns.mwr.status === 'available'
              ? `${returns.mwr.returnBps} bps`
              : 'unavailable'}
          </p>
        </div>
      ) : null}

      <WriteGuard readOnly={readOnly}>
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(event) => void createBenchmark(event)}
        >
          <Input
            id="benchmark-name"
            name="benchmarkName"
            label="Benchmark name"
          />
          <Input
            id="benchmark-start-on"
            name="benchmarkStartOn"
            label="Benchmark start date"
            type="date"
          />
          <Input
            id="benchmark-start-value"
            name="benchmarkStartValue"
            label="Benchmark start value"
          />
          <Input
            id="benchmark-end-on"
            name="benchmarkEndOn"
            label="Benchmark end date"
            type="date"
          />
          <Input
            id="benchmark-end-value"
            name="benchmarkEndValue"
            label="Benchmark end value"
          />
          <Button type="submit" disabled={pending}>
            Record benchmark
          </Button>
        </form>
      </WriteGuard>

      {benchmarks.length > 0 ? (
        <ul>
          {benchmarks.map((series) => (
            <li key={series.id}>
              {series.name}:{' '}
              {series.comparison.status === 'available'
                ? `${series.comparison.changeBps} bps`
                : 'unavailable'}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
