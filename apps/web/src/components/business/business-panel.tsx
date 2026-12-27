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

type Profile = {
  id: string;
  name: string;
  defaultCurrency: string;
  accountIds: string[];
};

type Client = {
  id: string;
  businessId: string;
  name: string;
};

type Invoice = {
  id: string;
  clientId: string;
  totalMinor: number;
  currency: string;
  status: string;
};

type Transaction = {
  id: string;
  kind: string;
  originalAmountMinor: number;
  originalCurrency: string;
  reversed: boolean;
};

type Mileage = {
  id: string;
  tripOn: string;
  distanceMetres: number;
  purpose: string;
  estimateMinor: number | null;
  linkedTransactionId: string | null;
};

type Pnl = {
  incomeMinor: number;
  expenseMinor: number;
  profitMinor: number;
  unconverted?: Array<{
    amountMinor: number;
    currency: string;
    kind: string;
  }>;
};

type Cash = {
  postedCashMinor: number;
  unpaidInvoiceMinor: number;
  currency: string;
};

type TaxEstimate = {
  status: string;
  label?: string;
  taxMinor?: number;
  profitMinor?: number;
};

function money(amountMinor: number, currency: string): string {
  return `${formatMinor(amountMinor, 2)} ${currency}`;
}

function currentYearOfAssessment(): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
  }).format(new Date());
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${start}/${start + 1}`;
}

export function BusinessPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [mileage, setMileage] = useState<Mileage[]>([]);
  const [pnl, setPnl] = useState<Pnl | null>(null);
  const [cash, setCash] = useState<Cash | null>(null);
  const [tax, setTax] = useState<TaxEstimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const active = profiles?.[0] ?? null;
  const yearOfAssessment = currentYearOfAssessment();

  async function load() {
    const [accountsResponse, profilesResponse, transactionsResponse] =
      await Promise.all([
        fetch('/api/ledger/accounts', { credentials: 'include' }),
        fetch('/api/business/profiles', { credentials: 'include' }),
        fetch('/api/ledger/transactions', { credentials: 'include' }),
      ]);
    if (!profilesResponse.ok) {
      setError('Could not load business records.');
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
    if (transactionsResponse.ok) {
      const body = (await transactionsResponse.json()) as {
        transactions: Transaction[];
      };
      setTransactions(body.transactions);
    }
    const profilesBody = (await profilesResponse.json()) as {
      profiles: Profile[];
    };
    setProfiles(profilesBody.profiles);
    const businessId = profilesBody.profiles[0]?.id;
    if (!businessId) {
      setClients([]);
      setInvoices([]);
      setMileage([]);
      setPnl(null);
      setCash(null);
      setTax(null);
      return;
    }
    const [
      clientsResponse,
      invoicesResponse,
      mileageResponse,
      pnlResponse,
      cashResponse,
      taxResponse,
    ] = await Promise.all([
      fetch(`/api/business/clients?businessId=${businessId}`, {
        credentials: 'include',
      }),
      fetch(`/api/business/invoices?businessId=${businessId}`, {
        credentials: 'include',
      }),
      fetch(`/api/business/mileage?businessId=${businessId}`, {
        credentials: 'include',
      }),
      fetch(
        `/api/business/pnl?businessId=${businessId}&fromOn=${yearOfAssessment.slice(0, 4)}-04-01&toOn=${yearOfAssessment.slice(5)}-03-31`,
        { credentials: 'include' },
      ),
      fetch(`/api/business/cash?businessId=${businessId}`, {
        credentials: 'include',
      }),
      fetch(
        `/api/business/tax-estimate?businessId=${businessId}&yearOfAssessment=${yearOfAssessment}`,
        { credentials: 'include' },
      ),
    ]);
    if (clientsResponse.ok) {
      setClients(
        ((await clientsResponse.json()) as { clients: Client[] }).clients,
      );
    }
    if (invoicesResponse.ok) {
      setInvoices(
        ((await invoicesResponse.json()) as { invoices: Invoice[] }).invoices,
      );
    }
    if (mileageResponse.ok) {
      setMileage(
        ((await mileageResponse.json()) as { mileage: Mileage[] }).mileage,
      );
    }
    if (pnlResponse.ok) {
      setPnl((await pnlResponse.json()) as Pnl);
    }
    if (cashResponse.ok) {
      setCash((await cashResponse.json()) as Cash);
    }
    if (taxResponse.ok) {
      setTax((await taxResponse.json()) as TaxEstimate);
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
      setError(payload.message ?? 'Could not save business records.');
      return false;
    }
    await load();
    return true;
  }

  async function createBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ok = await postJson('/api/business/profiles', {
      name: String(form.get('businessName') ?? ''),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function linkAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) {
      return;
    }
    const form = new FormData(event.currentTarget);
    await postJson(`/api/business/profiles/${active.id}/accounts`, {
      financialAccountId: String(form.get('financialAccountId') ?? ''),
    });
  }

  async function createClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) {
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ok = await postJson('/api/business/clients', {
      businessId: active.id,
      name: String(form.get('clientName') ?? ''),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) {
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const amount = parseMajorToMinor(
      String(form.get('invoiceAmount') ?? ''),
      2,
    );
    if (amount === null) {
      setError('Invoice amount must use integer minor units.');
      return;
    }
    const ok = await postJson('/api/business/invoices', {
      businessId: active.id,
      clientId: String(form.get('invoiceClientId') ?? ''),
      issuedOn: String(form.get('invoiceDate') ?? ''),
      lines: [
        {
          description: String(form.get('invoiceDescription') ?? ''),
          amountMinor: amount,
        },
      ],
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function sendInvoice(invoiceId: string) {
    await postJson(`/api/business/invoices/${invoiceId}/send`, {});
  }

  async function linkInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await postJson(
      `/api/business/invoices/${String(form.get('invoiceId') ?? '')}/link`,
      { transactionId: String(form.get('transactionId') ?? '') },
    );
  }

  async function voidInvoice(invoiceId: string) {
    await postJson(`/api/business/invoices/${invoiceId}/void`, {});
  }

  async function linkMileage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await postJson(
      `/api/business/mileage/${String(form.get('mileageId') ?? '')}/link`,
      { transactionId: String(form.get('reimbursementId') ?? '') },
    );
  }

  async function createMileage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) {
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const rateRaw = String(form.get('mileageRate') ?? '').trim();
    const rate = rateRaw === '' ? null : parseMajorToMinor(rateRaw, 2);
    if (rateRaw !== '' && rate === null) {
      setError('Mileage rate must use integer minor units.');
      return;
    }
    const ok = await postJson('/api/business/mileage', {
      businessId: active.id,
      tripOn: String(form.get('mileageDate') ?? ''),
      kilometres: String(form.get('mileageKilometres') ?? ''),
      purpose: String(form.get('mileagePurpose') ?? ''),
      ...(rate === null ? {} : { rateMinorPerKilometre: rate }),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function saveTaxTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reliefRaw = String(form.get('taxRelief') ?? '').trim();
    const relief =
      reliefRaw === '0' || reliefRaw === '0.00'
        ? 0
        : parseMajorToMinor(reliefRaw, 2);
    const rateBpsRaw = String(form.get('taxRateBps') ?? '').trim();
    if (relief === null) {
      setError('Personal relief must use integer minor units.');
      return;
    }
    if (!/^(0|[1-9]\d*)$/.test(rateBpsRaw)) {
      setError('Tax rate must use integer basis points.');
      return;
    }
    const rateBps = Number(rateBpsRaw);
    await postJson('/api/business/tax-tables', {
      jurisdiction: String(form.get('taxJurisdiction') ?? ''),
      yearOfAssessment: String(form.get('taxYear') ?? ''),
      effectiveOn: String(form.get('taxEffectiveOn') ?? ''),
      sourceCitation: String(form.get('taxSource') ?? ''),
      personalReliefMinor: relief,
      bands: [
        {
          thresholdMinor: 0,
          rateBps,
        },
      ],
    });
  }

  const incomeRows = transactions.filter(
    (row) => row.kind === 'income' && !row.reversed,
  );
  const linkedAccountNames = (active?.accountIds ?? [])
    .map(
      (accountId) =>
        accounts.find((account) => account.id === accountId)?.name ?? null,
    )
    .filter((name): name is string => name !== null);
  const clientNames = clients.map((client) => client.name);

  return (
    <section
      id="business"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Business</h2>
      <p className="mt-2 max-w-2xl text-muted">
        Keep each business on its own cash or bank accounts. An invoice writes
        no journal until a matching posted income row is linked. Mileage stays a
        log. Tax figures are labelled estimates.
      </p>
      {error ? (
        <p className="mt-3 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}

      {profiles && profiles.length === 0 ? (
        <p className="mt-4 text-muted">
          No businesses, clients, or invoices yet.
        </p>
      ) : null}

      <WriteGuard readOnly={readOnly}>
        <form
          className="mt-4 grid gap-3 md:grid-cols-2"
          onSubmit={createBusiness}
        >
          <Input id="business-name" name="businessName" label="Business name" />
          <Button type="submit" disabled={pending}>
            Create business
          </Button>
        </form>
      </WriteGuard>

      {active ? (
        <>
          <p className="mt-4 text-sm text-ink">
            {active.name} · {active.defaultCurrency}
          </p>
          <p className="mt-1 text-sm text-ink">
            Linked accounts:{' '}
            {linkedAccountNames.length > 0
              ? linkedAccountNames.join(', ')
              : 'none'}
          </p>
          <p className="mt-1 text-sm text-ink">
            Clients: {clientNames.length > 0 ? clientNames.join(', ') : 'none'}
          </p>
          <WriteGuard readOnly={readOnly}>
            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={linkAccount}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="business-account"
              >
                Business account
                <select
                  id="business-account"
                  name="financialAccountId"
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
                Link account
              </Button>
            </form>

            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={createClient}
            >
              <Input id="client-name" name="clientName" label="Client name" />
              <Button type="submit" disabled={pending}>
                Create client
              </Button>
            </form>

            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={createInvoice}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="invoice-client"
              >
                Invoice client
                <select
                  id="invoice-client"
                  name="invoiceClientId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                >
                  <option value="">Select a client</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
              </label>
              <Input
                id="invoice-description"
                name="invoiceDescription"
                label="Invoice description"
              />
              <Input
                id="invoice-amount"
                name="invoiceAmount"
                label="Invoice amount"
              />
              <Input
                id="invoice-date"
                name="invoiceDate"
                label="Invoice date"
                type="date"
              />
              <Button type="submit" disabled={pending}>
                Create invoice
              </Button>
            </form>
          </WriteGuard>

          <ul className="mt-4 grid gap-2">
            {invoices.map((invoice) => (
              <li key={invoice.id} className="text-sm text-ink">
                Invoice {money(invoice.totalMinor, invoice.currency)} ·{' '}
                {invoice.status}
                {invoice.status === 'draft' && !readOnly ? (
                  <Button
                    className="ml-3"
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      void sendInvoice(invoice.id);
                    }}
                  >
                    Send invoice
                  </Button>
                ) : null}
                {(invoice.status === 'draft' || invoice.status === 'sent') &&
                !readOnly ? (
                  <Button
                    className="ml-3"
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      void voidInvoice(invoice.id);
                    }}
                  >
                    Void invoice
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>

          <WriteGuard readOnly={readOnly}>
            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={linkInvoice}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="sent-invoice"
              >
                Sent invoice
                <select
                  id="sent-invoice"
                  name="invoiceId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                >
                  <option value="">Select a sent invoice</option>
                  {invoices
                    .filter((invoice) => invoice.status === 'sent')
                    .map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {money(invoice.totalMinor, invoice.currency)}
                      </option>
                    ))}
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="posted-income"
              >
                Posted income
                <select
                  id="posted-income"
                  name="transactionId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                  onFocus={() => {
                    void load();
                  }}
                >
                  <option value="">Select posted income</option>
                  {incomeRows.map((row) => (
                    <option key={row.id} value={row.id}>
                      {money(row.originalAmountMinor, row.originalCurrency)}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" disabled={pending}>
                Link payment
              </Button>
            </form>

            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={createMileage}
            >
              <Input
                id="mileage-kilometres"
                name="mileageKilometres"
                label="Mileage kilometres"
              />
              <Input
                id="mileage-purpose"
                name="mileagePurpose"
                label="Mileage purpose"
              />
              <Input
                id="mileage-rate"
                name="mileageRate"
                label="Rate per kilometre"
              />
              <Input
                id="mileage-date"
                name="mileageDate"
                label="Mileage date"
                type="date"
              />
              <Button type="submit" disabled={pending}>
                Record mileage
              </Button>
            </form>
          </WriteGuard>
          <ul className="mt-3 grid gap-1 text-sm text-ink">
            {mileage.map((row) => (
              <li key={row.id}>
                {row.tripOn}: {row.distanceMetres} m · {row.purpose}
                {row.estimateMinor !== null
                  ? ` · estimate ${money(row.estimateMinor, active.defaultCurrency)}`
                  : ''}
                {row.linkedTransactionId ? ' · reimbursed' : ''}
              </li>
            ))}
          </ul>
          <WriteGuard readOnly={readOnly}>
            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={linkMileage}
            >
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="unreimbursed-mileage"
              >
                Unreimbursed mileage
                <select
                  id="unreimbursed-mileage"
                  name="mileageId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                >
                  <option value="">Select mileage</option>
                  {mileage
                    .filter((row) => row.linkedTransactionId === null)
                    .map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.tripOn} · {row.purpose}
                      </option>
                    ))}
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="posted-reimbursement"
              >
                Posted reimbursement
                <select
                  id="posted-reimbursement"
                  name="reimbursementId"
                  className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                  required
                  onFocus={() => {
                    void load();
                  }}
                >
                  <option value="">Select a reimbursement row</option>
                  {incomeRows.map((row) => (
                    <option key={row.id} value={row.id}>
                      {money(row.originalAmountMinor, row.originalCurrency)}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" disabled={pending}>
                Link reimbursement
              </Button>
            </form>
          </WriteGuard>

          {cash ? (
            <p className="mt-4 text-sm text-ink">
              Posted business cash: {money(cash.postedCashMinor, cash.currency)}
              . Unpaid invoices: {money(cash.unpaidInvoiceMinor, cash.currency)}
              .
            </p>
          ) : null}
          {pnl ? (
            <p className="mt-2 text-sm text-ink">
              P&amp;L income {money(pnl.incomeMinor, active.defaultCurrency)},
              expense {money(pnl.expenseMinor, active.defaultCurrency)}, profit{' '}
              {money(pnl.profitMinor, active.defaultCurrency)}.
            </p>
          ) : null}
          {(pnl?.unconverted ?? []).map((row) => (
            <p
              key={`${row.kind}-${row.currency}-${row.amountMinor}`}
              className="mt-1 text-sm text-ink"
            >
              {money(row.amountMinor, row.currency)} {row.kind} could not
              convert into {active.defaultCurrency}.
            </p>
          ))}

          <WriteGuard readOnly={readOnly}>
            <form
              className="mt-4 grid gap-3 md:grid-cols-2"
              onSubmit={saveTaxTable}
            >
              <Input
                id="tax-jurisdiction"
                name="taxJurisdiction"
                label="Tax jurisdiction"
              />
              <Input id="tax-year" name="taxYear" label="Year of assessment" />
              <Input
                id="tax-effective"
                name="taxEffectiveOn"
                label="Tax effective date"
                type="date"
              />
              <Input
                id="tax-source"
                name="taxSource"
                label="Tax source citation"
              />
              <Input id="tax-relief" name="taxRelief" label="Personal relief" />
              <Input
                id="tax-rate-bps"
                name="taxRateBps"
                label="First band rate in basis points"
              />
              <Button type="submit" disabled={pending}>
                Save tax table
              </Button>
            </form>
          </WriteGuard>
          {tax ? (
            <p className="mt-3 text-sm text-ink">
              {tax.status === 'available'
                ? `Tax estimate ${money(tax.taxMinor ?? 0, active.defaultCurrency)}.`
                : 'Tax estimate unavailable until a sourced rate table exists.'}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
