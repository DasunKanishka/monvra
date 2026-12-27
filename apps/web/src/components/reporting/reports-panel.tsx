import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { getSelectedWorkspaceId } from '../../lib/workspace';
import { ReportDownloads, type AppliedReport } from './report-downloads';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor } from '../ledger/money';

type Account = { id: string; name: string };
type Category = { id: string; name: string };
type Tag = { id: string; name: string };
type Period = { id: string; startOn: string; endOn: string };
type Portfolio = { id: string; name: string };
type Business = { id: string; name: string };

type Overview = {
  currency: string;
  fromOn: string;
  toOn: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  categories: Array<{ categoryId: string; spentMinor: number }>;
  uncategorisedMinor: number;
  heatmap: Array<{ on: string; expenseMinor: number }>;
  comparison: {
    currentMinor: number;
    previousMinor: number;
    deltaMinor: number;
    previousFromOn: string;
    previousToOn: string;
  };
  unconverted: Array<{
    transactionId: string;
    amountMinor: number;
    currency: string;
  }>;
  empty: boolean;
};

type BudgetReport =
  | { status: 'unavailable' }
  | {
      status: 'available';
      envelopes: Array<{
        id: string;
        name: string;
        allocatedMinor: number;
        spentMinor: number;
        remainingMinor: number;
      }>;
    };

type CashReport = {
  postedCashAndBank: Array<{ accountId: string; balanceMinor: number }>;
  projectedCash: { startingSpendableMinor: number };
};

type InvestmentReport =
  | { status: 'unavailable' }
  | {
      status: 'available';
      allocation: {
        rows: Array<{
          securityId: string;
          status: string;
          allocationBps?: number;
          marketValueMinor?: number;
        }>;
      };
      twr: { status: string; returnBps?: number };
      mwr: { status: string; returnBps?: number };
    };

type BusinessReport =
  | { status: 'unavailable' }
  | {
      status: 'available';
      pnl: { incomeMinor: number; expenseMinor: number; profitMinor: number };
    };

function money(amountMinor: number): string {
  return formatMinor(amountMinor, 2);
}

function queryString(filters: {
  fromOn: string;
  toOn: string;
  accountId: string;
  categoryId: string;
  tagId: string;
}): string {
  const params = new URLSearchParams();
  if (filters.fromOn) params.set('fromOn', filters.fromOn);
  if (filters.toOn) params.set('toOn', filters.toOn);
  if (filters.accountId) params.set('accountId', filters.accountId);
  if (filters.categoryId) params.set('categoryId', filters.categoryId);
  if (filters.tagId) params.set('tagId', filters.tagId);
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export function ReportsPanel() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [fromOn, setFromOn] = useState('');
  const [toOn, setToOn] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [tagId, setTagId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [portfolioId, setPortfolioId] = useState('');
  const [businessId, setBusinessId] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [budget, setBudget] = useState<BudgetReport | null>(null);
  const [cash, setCash] = useState<CashReport | null>(null);
  const [investments, setInvestments] = useState<InvestmentReport | null>(null);
  const [business, setBusiness] = useState<BusinessReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<AppliedReport | null>(null);
  const [loading, setLoading] = useState(true);
  const loadSequence = useRef(0);

  const filters = useMemo(
    () => ({ fromOn, toOn, accountId, categoryId, tagId }),
    [fromOn, toOn, accountId, categoryId, tagId],
  );

  async function loadLookups() {
    const [
      accountResponse,
      categoryResponse,
      tagResponse,
      periodResponse,
      portfolioResponse,
      businessResponse,
    ] = await Promise.all([
      fetch('/api/ledger/accounts', { credentials: 'include' }),
      fetch('/api/ledger/categories', { credentials: 'include' }),
      fetch('/api/budget/tags', { credentials: 'include' }),
      fetch('/api/budget/periods', { credentials: 'include' }),
      fetch('/api/investments/portfolios', { credentials: 'include' }),
      fetch('/api/business/profiles', { credentials: 'include' }),
    ]);
    if (accountResponse.ok) {
      setAccounts(
        ((await accountResponse.json()) as { accounts: Account[] }).accounts,
      );
    }
    if (categoryResponse.ok) {
      setCategories(
        ((await categoryResponse.json()) as { categories: Category[] })
          .categories,
      );
    }
    if (tagResponse.ok) {
      setTags(((await tagResponse.json()) as { tags: Tag[] }).tags);
    }
    if (periodResponse.ok) {
      setPeriods(
        ((await periodResponse.json()) as { periods: Period[] }).periods,
      );
    }
    if (portfolioResponse.ok) {
      setPortfolios(
        ((await portfolioResponse.json()) as { portfolios: Portfolio[] })
          .portfolios,
      );
    }
    if (businessResponse.ok) {
      setBusinesses(
        ((await businessResponse.json()) as { profiles: Business[] }).profiles,
      );
    }
  }

  async function loadReports() {
    const sequence = ++loadSequence.current;
    const workspaceId = getSelectedWorkspaceId();
    const requested = { ...filters };
    setError(null);
    setLoading(true);
    const suffix = queryString(requested);
    try {
      const params = new URLSearchParams(suffix.replace(/^\?/, ''));
      if (periodId) params.set('periodId', periodId);
      if (portfolioId) params.set('portfolioId', portfolioId);
      if (businessId) params.set('businessId', businessId);
      const encoded = params.toString();
      const response = await fetch(
        `/api/reports/dashboard${encoded ? `?${encoded}` : ''}`,
        { credentials: 'include' },
      );
      if (sequence !== loadSequence.current) return;
      if (!response.ok) {
        setApplied(null);
        setError('Could not load reports.');
        return;
      }
      const dashboard = (await response.json()) as Record<
        'overview' | 'budget' | 'cash' | 'investments' | 'business',
        { status: number; body: unknown }
      >;
      const part = (name: keyof typeof dashboard) =>
        new Response(JSON.stringify(dashboard[name].body), {
          status: dashboard[name].status,
          headers: { 'content-type': 'application/json' },
        });
      const overviewResponse = part('overview');
      const budgetResponse = part('budget');
      const cashResponse = part('cash');
      const investmentResponse = part('investments');
      const businessResponse = part('business');
      if (sequence !== loadSequence.current) return;
      if (!overviewResponse.ok) {
        setApplied(null);
        setError('Could not load reports.');
        return;
      }
      const nextOverview = (await overviewResponse.json()) as Overview;
      if (
        sequence !== loadSequence.current ||
        workspaceId !== getSelectedWorkspaceId()
      ) {
        return;
      }
      setOverview(nextOverview);
      setApplied({
        workspaceId,
        filters: {
          ...requested,
          fromOn: nextOverview.fromOn,
          toOn: nextOverview.toOn,
        },
      });
      setFromOn((current) => current || nextOverview.fromOn);
      setToOn((current) => current || nextOverview.toOn);
      await readModuleReports(
        budgetResponse,
        cashResponse,
        investmentResponse,
        businessResponse,
        sequence,
      );
    } catch {
      if (sequence === loadSequence.current) {
        setApplied(null);
        setError('Could not load reports.');
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }

  async function readModuleReports(
    budgetResponse: Response,
    cashResponse: Response,
    investmentResponse: Response,
    businessResponse: Response,
    sequence: number,
  ) {
    try {
      const [nextBudget, nextCash, nextInvestments, nextBusiness] =
        await Promise.all([
          budgetResponse.ok ? budgetResponse.json() : Promise.resolve(null),
          cashResponse.ok ? cashResponse.json() : Promise.resolve(null),
          investmentResponse.ok
            ? investmentResponse.json()
            : Promise.resolve(null),
          businessResponse.ok ? businessResponse.json() : Promise.resolve(null),
        ]);
      if (sequence !== loadSequence.current) return;
      if (budgetResponse.ok) setBudget(nextBudget as BudgetReport);
      if (cashResponse.ok) setCash(nextCash as CashReport);
      if (investmentResponse.ok) {
        setInvestments(nextInvestments as InvestmentReport);
      }
      if (businessResponse.ok) setBusiness(nextBusiness as BusinessReport);
    } catch {
      if (sequence === loadSequence.current) {
        setError('Could not load reports.');
      }
    }
  }

  useEffect(() => {
    void loadLookups();
    void loadReports();
    function refresh() {
      void loadLookups();
      void loadReports();
    }
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => {
      loadSequence.current += 1;
      window.removeEventListener('monvra:ledger-changed', refresh);
    };
    // Initial load only; filter submits call loadReports directly.
  }, []);

  function categoryName(id: string): string {
    return categories.find((category) => category.id === id)?.name ?? id;
  }

  async function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await loadLookups();
    await loadReports();
  }

  const filtersChanged = Boolean(
    applied &&
    (Object.keys(filters) as Array<keyof typeof filters>).some(
      (key) => filters[key] !== applied.filters[key],
    ),
  );
  const maxCategory = Math.max(
    1,
    ...(overview?.categories.map((row) => Math.abs(row.spentMinor)) ?? [1]),
    Math.abs(overview?.uncategorisedMinor ?? 0),
  );

  return (
    <section
      id="reports"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Reports</h2>
      <p className="mt-2 max-w-2xl text-muted">
        Filter posted books and read the same integer figures as tables, charts,
        and CSV, JSON, PDF, or XLSX downloads. A report writes no journal.
        Posted cash stays distinct from projected cash.
      </p>
      {error ? (
        <p className="mt-3 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}

      <form
        className="mt-4 grid gap-3 md:grid-cols-2"
        onSubmit={(event) => void applyFilters(event)}
      >
        <Input
          id="report-from"
          label="From date"
          type="date"
          value={fromOn}
          onChange={(event) => setFromOn(event.target.value)}
        />
        <Input
          id="report-to"
          label="To date"
          type="date"
          value={toOn}
          onChange={(event) => setToOn(event.target.value)}
        />
        <label
          className="flex flex-col gap-2 text-sm text-ink"
          htmlFor="report-account"
        >
          Account
          <select
            id="report-account"
            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="">All accounts</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label
          className="flex flex-col gap-2 text-sm text-ink"
          htmlFor="report-category"
        >
          Category
          <select
            id="report-category"
            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label
          className="flex flex-col gap-2 text-sm text-ink"
          htmlFor="report-tag"
        >
          Tag
          <select
            id="report-tag"
            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
            value={tagId}
            onChange={(event) => setTagId(event.target.value)}
          >
            <option value="">All tags</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <Button type="submit">Apply filters</Button>
        </div>
      </form>

      {overview?.empty ? (
        <p className="mt-4 text-muted">No posted report figures yet.</p>
      ) : null}

      {overview && !overview.empty ? (
        <>
          <dl className="mt-4 grid gap-2 text-sm text-ink md:grid-cols-3">
            <div>
              <dt>Income</dt>
              <dd>Income {money(overview.incomeMinor)}</dd>
            </div>
            <div>
              <dt>Expense</dt>
              <dd>Expense {money(overview.expenseMinor)}</dd>
            </div>
            <div>
              <dt>Net</dt>
              <dd>Net {money(overview.netMinor)}</dd>
            </div>
          </dl>
          {(overview.unconverted ?? []).map((row) => (
            <p key={row.transactionId} className="mt-2 text-sm text-ink">
              {money(row.amountMinor)} {row.currency} could not convert into{' '}
              {overview.currency}.
            </p>
          ))}

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="font-medium text-ink">Spend by category</h3>
              <svg
                role="img"
                aria-label="Spend by category chart"
                viewBox="0 0 240 80"
                className="mt-2 h-20 w-full"
              >
                {overview.categories.map((row, index) => {
                  const width = Math.round(
                    (Math.abs(row.spentMinor) / maxCategory) * 200,
                  );
                  return (
                    <g key={row.categoryId}>
                      <rect
                        x="0"
                        y={index * 18}
                        width={width}
                        height="12"
                        className="fill-ink"
                      />
                      <text
                        x={width + 6}
                        y={index * 18 + 10}
                        className="fill-ink text-[10px]"
                      >
                        {money(row.spentMinor)}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <table
                className="mt-2 w-full text-left text-sm"
                aria-label="Spend by category"
              >
                <thead>
                  <tr>
                    <th scope="col">Category</th>
                    <th scope="col">Spent</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.categories.map((row) => (
                    <tr key={row.categoryId}>
                      <td>{categoryName(row.categoryId)}</td>
                      <td>{money(row.spentMinor)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>Uncategorised</td>
                    <td>{money(overview.uncategorisedMinor)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="font-medium text-ink">Daily expense heatmap</h3>
              <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
                {overview.heatmap.map((cell) => (
                  <div
                    key={cell.on}
                    className="min-w-0 border border-line p-1 text-xs text-ink [overflow-wrap:normal]"
                  >
                    {cell.on} · {money(cell.expenseMinor)}
                  </div>
                ))}
              </div>
              <table
                className="mt-2 w-full text-left text-sm"
                aria-label="Daily expense heatmap"
              >
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Expense</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.heatmap.map((cell) => (
                    <tr key={cell.on}>
                      <td>{cell.on}</td>
                      <td>{money(cell.expenseMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-6">
            <h3 className="font-medium text-ink">Prior range comparison</h3>
            <p className="mt-1 text-sm text-muted">
              Current expense {money(overview.comparison.currentMinor)}.
              Previous expense {money(overview.comparison.previousMinor)}. Delta{' '}
              {money(overview.comparison.deltaMinor)}.
            </p>
            <table
              className="mt-2 w-full text-left text-sm"
              aria-label="Prior range comparison"
            >
              <thead>
                <tr>
                  <th scope="col">Range</th>
                  <th scope="col">Expense</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    {overview.fromOn} to {overview.toOn}
                  </td>
                  <td>{money(overview.comparison.currentMinor)}</td>
                </tr>
                <tr>
                  <td>
                    {overview.comparison.previousFromOn} to{' '}
                    {overview.comparison.previousToOn}
                  </td>
                  <td>{money(overview.comparison.previousMinor)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <div className="mt-6 grid gap-3 md:grid-cols-2">
        <label
          className="flex flex-col gap-2 text-sm text-ink"
          htmlFor="report-period"
        >
          Budget period
          <select
            id="report-period"
            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
            value={periodId}
            onChange={(event) => setPeriodId(event.target.value)}
          >
            <option value="">Open period</option>
            {periods.map((period) => (
              <option key={period.id} value={period.id}>
                {period.startOn} to {period.endOn}
              </option>
            ))}
          </select>
        </label>
        <label
          className="flex flex-col gap-2 text-sm text-ink"
          htmlFor="report-portfolio"
        >
          Portfolio
          <select
            id="report-portfolio"
            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
            value={portfolioId}
            onChange={(event) => setPortfolioId(event.target.value)}
          >
            <option value="">Select a portfolio</option>
            {portfolios.map((portfolio) => (
              <option key={portfolio.id} value={portfolio.id}>
                {portfolio.name}
              </option>
            ))}
          </select>
        </label>
        <label
          className="flex flex-col gap-2 text-sm text-ink"
          htmlFor="report-business"
        >
          Business
          <select
            id="report-business"
            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
            value={businessId}
            onChange={(event) => setBusinessId(event.target.value)}
          >
            <option value="">Select a business</option>
            {businesses.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <Button
            type="button"
            onClick={() => {
              void loadLookups();
              void loadReports();
            }}
          >
            Refresh module reports
          </Button>
        </div>
      </div>

      {budget?.status === 'unavailable' ? (
        <p className="mt-3 text-sm text-muted">Budget report unavailable.</p>
      ) : null}
      {budget?.status === 'available' ? (
        <table
          className="mt-3 w-full text-left text-sm"
          aria-label="Budget report"
        >
          <thead>
            <tr>
              <th scope="col">Envelope</th>
              <th scope="col">Allocated</th>
              <th scope="col">Spent</th>
              <th scope="col">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {budget.envelopes.map((envelope) => (
              <tr key={envelope.id}>
                <td>{envelope.name}</td>
                <td>{money(envelope.allocatedMinor)}</td>
                <td>{money(envelope.spentMinor)}</td>
                <td>{money(envelope.remainingMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {cash ? (
        <div className="mt-4 text-sm text-ink">
          <p>
            Posted cash and bank:{' '}
            {cash.postedCashAndBank.length === 0
              ? 'none yet'
              : cash.postedCashAndBank
                  .map((row) => money(row.balanceMinor))
                  .join(', ')}
          </p>
          <p className="mt-1">
            Projected cash: {money(cash.projectedCash.startingSpendableMinor)}
          </p>
        </div>
      ) : null}

      {investments?.status === 'unavailable' ? (
        <p className="mt-3 text-sm text-muted">
          Investment report unavailable.
        </p>
      ) : null}
      {investments?.status === 'available' ? (
        <table
          className="mt-3 w-full text-left text-sm"
          aria-label="Investment allocation"
        >
          <thead>
            <tr>
              <th scope="col">Holding</th>
              <th scope="col">Allocation</th>
            </tr>
          </thead>
          <tbody>
            {investments.allocation.rows.map((row) => (
              <tr key={row.securityId}>
                <td>{row.securityId}</td>
                <td>
                  {row.status === 'valued' && row.allocationBps !== undefined
                    ? `${row.allocationBps} bp`
                    : 'unvalued'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {business?.status === 'unavailable' ? (
        <p className="mt-3 text-sm text-muted">Business report unavailable.</p>
      ) : null}
      {business?.status === 'available' ? (
        <p className="mt-3 text-sm text-ink">
          Business profit {money(business.pnl.profitMinor)}. This figure stays
          distinct from posted cash.
        </p>
      ) : null}

      <ReportDownloads
        applied={applied}
        disabled={loading || !applied}
        filtersChanged={filtersChanged}
      />
    </section>
  );
}
