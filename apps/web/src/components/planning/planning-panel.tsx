import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor, parseMajorToMinor } from '../ledger/money';
import { LongTermPanel } from './long-term-panel';
import { PayoffPanel } from './payoff-panel';

type BillOccurrence = {
  id: string;
  dueOn: string;
  status: string;
  expectedAmountMinor: number;
};

type Bill = {
  id: string;
  name: string;
  expectedAmountMinor: number;
  currency: string;
  cadence: string;
  nextDueOn: string;
  occurrences: BillOccurrence[];
};

type Goal = {
  id: string;
  name: string;
  targetAmountMinor: number;
  plannedContributionMinor: number;
  progressMinor: number;
  remainingMinor: number;
  currency: string;
};

type Loan = {
  id: string;
  name: string;
  remainingPrincipalMinor: number;
  paymentMinor: number;
  currency: string;
  schedule: Array<{ id: string; dueOn: string; status: string }>;
};

type Reminder = {
  kind: string;
  source: string;
  dueOn: string;
};

type CashFlow = {
  startingSpendableMinor: number;
  cardLiabilityMinor: number;
  months: Array<{
    month: string;
    actualStartMinor: number;
    projectedEndMinor: number;
  }>;
  unconverted?: Array<{ amountMinor: number; currency: string }>;
};

type SafeToSpend = {
  unallocatedMinor: number;
  reservedMinor: number;
  unpaidBillsMinor: number;
  loanPaymentsDueMinor: number;
  goalContributionsMinor: number;
  coveredByEnvelopeMinor: number;
  planningCommitmentsMinor: number;
  safeToSpendMinor: number;
  unconverted?: Array<{ amountMinor: number; currency: string }>;
};

type PostedTransaction = {
  id: string;
  payee: string;
  reversed?: boolean;
};

type RecurrenceCandidate = {
  id: string;
  name: string;
  cadence: string;
  amountMinor: number;
  currency: string;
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

export function PlanningPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [currency, setCurrency] = useState('LKR');
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [loans, setLoans] = useState<Loan[] | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [cashFlow, setCashFlow] = useState<CashFlow | null>(null);
  const [safeToSpend, setSafeToSpend] = useState<SafeToSpend | null>(null);
  const [transactions, setTransactions] = useState<PostedTransaction[]>([]);
  const [candidates, setCandidates] = useState<RecurrenceCandidate[] | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [payoffRefreshKey, setPayoffRefreshKey] = useState(0);

  async function load() {
    const [
      billsResponse,
      goalsResponse,
      loansResponse,
      remindersResponse,
      cashFlowResponse,
      safeResponse,
      transactionsResponse,
      preferencesResponse,
    ] = await Promise.all([
      fetch('/api/planning/bills', { credentials: 'include' }),
      fetch('/api/planning/goals', { credentials: 'include' }),
      fetch('/api/planning/loans', { credentials: 'include' }),
      fetch('/api/planning/reminders', { credentials: 'include' }),
      fetch('/api/planning/cash-flow', { credentials: 'include' }),
      fetch('/api/planning/safe-to-spend', { credentials: 'include' }),
      fetch('/api/ledger/transactions', { credentials: 'include' }),
      fetch('/api/preferences', { credentials: 'include' }),
    ]);
    if (
      !billsResponse.ok ||
      !goalsResponse.ok ||
      !loansResponse.ok ||
      !remindersResponse.ok ||
      !cashFlowResponse.ok ||
      !safeResponse.ok
    ) {
      setError('Could not load planning.');
      return;
    }
    const billsBody = (await billsResponse.json()) as { bills: Bill[] };
    const goalsBody = (await goalsResponse.json()) as { goals: Goal[] };
    const loansBody = (await loansResponse.json()) as { loans: Loan[] };
    const remindersBody = (await remindersResponse.json()) as {
      reminders: Reminder[];
    };
    setBills(billsBody.bills);
    setGoals(goalsBody.goals);
    setLoans(loansBody.loans);
    setReminders(remindersBody.reminders);
    setCashFlow((await cashFlowResponse.json()) as CashFlow);
    setSafeToSpend((await safeResponse.json()) as SafeToSpend);
    if (transactionsResponse.ok) {
      const body = (await transactionsResponse.json()) as {
        transactions: PostedTransaction[];
      };
      setTransactions(
        body.transactions.filter((transaction) => !transaction.reversed),
      );
    }
    if (preferencesResponse.ok) {
      const preferences = (await preferencesResponse.json()) as {
        primaryCurrency?: string;
      };
      if (preferences.primaryCurrency) {
        setCurrency(preferences.primaryCurrency);
      }
    }
    setPayoffRefreshKey((value) => value + 1);
  }

  useEffect(() => {
    void load();
  }, []);

  async function postJson(url: string, body?: unknown) {
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        url,
        body
          ? {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {
              method: 'POST',
              credentials: 'include',
            },
      );
      if (!response.ok) {
        setError('Could not save the planning change.');
        return false;
      }
      await load();
      return true;
    } catch {
      setError('Could not save the planning change.');
      return false;
    } finally {
      setPending(false);
    }
  }

  async function runDetection() {
    setError(null);
    setPending(true);
    try {
      const response = await fetch('/api/planning/recurrence', {
        credentials: 'include',
      });
      if (!response.ok) {
        setError('Could not run recurrence detection.');
        return;
      }
      const body = (await response.json()) as {
        candidates: RecurrenceCandidate[];
      };
      setCandidates(body.candidates);
    } catch {
      setError('Could not run recurrence detection.');
    } finally {
      setPending(false);
    }
  }

  async function acceptCandidate(candidateId: string) {
    const accepted = await postJson('/api/planning/recurrence/accept', {
      candidateId,
    });
    if (accepted) {
      await runDetection();
    }
  }

  async function dismissCandidate(candidateId: string) {
    const dismissed = await postJson('/api/planning/recurrence/dismiss', {
      candidateId,
    });
    if (dismissed) {
      await runDetection();
    }
  }

  async function onCreateBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseMajorToMinor(String(form.get('amount') ?? ''), 2);
    if (amount == null) {
      setError('Bill amount must use currency minor units.');
      return;
    }
    const formElement = event.currentTarget;
    const created = await postJson('/api/planning/bills', {
      name: String(form.get('name') ?? ''),
      expectedAmountMinor: amount,
      cadence: String(form.get('cadence') ?? 'monthly'),
      nextDueOn: String(form.get('nextDueOn') ?? ''),
    });
    if (created) {
      formElement.reset();
    }
  }

  async function onCreateGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const target = parseMajorToMinor(String(form.get('target') ?? ''), 2);
    const planned = parseNonNegativeMajor(String(form.get('planned') ?? ''));
    if (target == null || planned == null) {
      setError('Goal amounts must use currency minor units.');
      return;
    }
    const formElement = event.currentTarget;
    const created = await postJson('/api/planning/goals', {
      name: String(form.get('name') ?? ''),
      targetAmountMinor: target,
      plannedContributionMinor: planned,
    });
    if (created) {
      formElement.reset();
    }
  }

  async function onCreateLoan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const principal = parseMajorToMinor(String(form.get('principal') ?? ''), 2);
    const payment = parseMajorToMinor(String(form.get('payment') ?? ''), 2);
    const rate = String(form.get('rate') ?? '');
    const rateMatch = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(rate.trim());
    if (principal == null || payment == null || !rateMatch) {
      setError('Loan amounts must use currency minor units.');
      return;
    }
    const fraction = rateMatch[2] ?? '';
    const denominator = 10 ** fraction.length;
    const numerator = Number(`${rateMatch[1]}${fraction}`);
    const formElement = event.currentTarget;
    const created = await postJson('/api/planning/loans', {
      name: String(form.get('name') ?? ''),
      principalMinor: principal,
      paymentMinor: payment,
      rateNumerator: numerator,
      rateDenominator: denominator * 100,
      nextDueOn: String(form.get('nextDueOn') ?? ''),
    });
    if (created) {
      formElement.reset();
    }
  }

  const empty =
    bills?.length === 0 && goals?.length === 0 && loans?.length === 0;

  return (
    <section
      id="planning"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Planning</h2>
      <p className="mt-2 max-w-xl text-muted">
        Record bills, savings goals, and loans. Scheduled items do not change
        posted account balances. Projected cash stays separate from posted
        balances.
      </p>
      {error ? (
        <p className="mt-4 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}
      {empty ? (
        <p className="mt-4 text-muted">No bills, goals, or loans yet.</p>
      ) : null}

      <section className="mt-6" aria-labelledby="planning-detection-heading">
        <h3
          id="planning-detection-heading"
          className="font-serif text-xl text-ink"
        >
          Recurring detection
        </h3>
        <p className="mt-2 max-w-xl text-sm text-muted">
          Detection reads posted history and suggests a bill only after you
          accept it. Past posts stay unlinked until you link them.
        </p>
        <div className="mt-3">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => void runDetection()}
          >
            Run detection
          </Button>
        </div>
        {candidates && candidates.length === 0 ? (
          <p className="mt-3 text-muted">No recurring candidates yet.</p>
        ) : null}
        {candidates && candidates.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-3">
            {candidates.map((candidate) => (
              <li
                key={candidate.id}
                className="flex flex-wrap items-center gap-2"
              >
                <span>
                  {candidate.name} ·{' '}
                  {money(candidate.amountMinor, candidate.currency)} ·{' '}
                  {candidate.cadence}
                </span>
                {readOnly ? null : (
                  <>
                    <Button
                      type="button"
                      disabled={pending}
                      onClick={() => void acceptCandidate(candidate.id)}
                    >
                      Accept candidate
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                      onClick={() => void dismissCandidate(candidate.id)}
                    >
                      Dismiss candidate
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {reminders.length > 0 ? (
        <section className="mt-6" aria-labelledby="planning-reminders-heading">
          <h3
            id="planning-reminders-heading"
            className="font-serif text-xl text-ink"
          >
            Reminders
          </h3>
          <ul className="mt-3 flex flex-col gap-1 text-sm text-ink">
            {reminders.map((reminder) => (
              <li key={`${reminder.source}-${reminder.dueOn}-${reminder.kind}`}>
                {reminder.kind === 'overdue' ? 'Overdue' : 'Due soon'} ·{' '}
                {reminder.dueOn}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {readOnly ? null : (
        <form
          className="mt-6 grid gap-3"
          onSubmit={(event) => void onCreateBill(event)}
        >
          <Input id="bill-name" name="name" label="Bill name" required />
          <Input
            id="bill-amount"
            name="amount"
            label="Bill amount"
            inputMode="decimal"
            required
          />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="bill-cadence"
          >
            Bill cadence
            <select
              id="bill-cadence"
              name="cadence"
              className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
              defaultValue="monthly"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <Input
            id="bill-next-due"
            name="nextDueOn"
            label="Bill next due"
            type="date"
            required
          />
          <Button type="submit" disabled={pending}>
            Create bill
          </Button>
        </form>
      )}

      {bills && bills.length > 0 ? (
        <ul className="mt-6 flex flex-col gap-4">
          {bills.map((bill) => (
            <li key={bill.id}>
              <p className="font-medium text-ink">
                {bill.name} · {money(bill.expectedAmountMinor, bill.currency)} ·{' '}
                {bill.cadence}
              </p>
              <ul className="mt-2 flex flex-col gap-2 text-sm">
                {bill.occurrences.map((occurrence) => (
                  <li key={occurrence.id} className="flex flex-wrap gap-2">
                    <span>
                      {occurrence.dueOn} · {occurrence.status}
                    </span>
                    {occurrence.status === 'unpaid' && !readOnly ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            void postJson(
                              `/api/planning/occurrences/${occurrence.id}/skip`,
                            )
                          }
                        >
                          Skip
                        </Button>
                        <label
                          className="flex flex-col gap-1 text-sm"
                          htmlFor={`link-${occurrence.id}`}
                        >
                          Link posted transaction
                          <select
                            id={`link-${occurrence.id}`}
                            className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                            defaultValue=""
                            onChange={(event) => {
                              if (!event.target.value) {
                                return;
                              }
                              void postJson(
                                `/api/planning/occurrences/${occurrence.id}/link`,
                                { transactionId: event.target.value },
                              );
                            }}
                          >
                            <option value="">Choose a posted row</option>
                            {transactions.map((transaction) => (
                              <option
                                key={transaction.id}
                                value={transaction.id}
                              >
                                {transaction.payee || transaction.id}
                              </option>
                            ))}
                          </select>
                        </label>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}

      {readOnly ? null : (
        <form
          className="mt-8 grid gap-3"
          onSubmit={(event) => void onCreateGoal(event)}
        >
          <Input id="goal-name" name="name" label="Goal name" required />
          <Input
            id="goal-target"
            name="target"
            label="Goal target"
            inputMode="decimal"
            required
          />
          <Input
            id="goal-planned"
            name="planned"
            label="Planned contribution"
            inputMode="decimal"
            required
          />
          <Button type="submit" disabled={pending}>
            Create goal
          </Button>
        </form>
      )}
      {goals && goals.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-3 text-sm">
          {goals.map((goal) => (
            <li key={goal.id}>
              {goal.name} · progress {money(goal.progressMinor, goal.currency)}{' '}
              · remaining {money(goal.remainingMinor, goal.currency)}
              {readOnly ? null : (
                <label
                  className="mt-2 flex flex-col gap-1"
                  htmlFor={`goal-link-${goal.id}`}
                >
                  Link posted contribution
                  <select
                    id={`goal-link-${goal.id}`}
                    className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                    defaultValue=""
                    onChange={(event) => {
                      if (!event.target.value) {
                        return;
                      }
                      void postJson(
                        `/api/planning/goals/${goal.id}/contributions`,
                        { transactionId: event.target.value },
                      );
                    }}
                  >
                    <option value="">Choose a posted row</option>
                    {transactions.map((transaction) => (
                      <option key={transaction.id} value={transaction.id}>
                        {transaction.payee || transaction.id}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {readOnly ? null : (
        <form
          className="mt-8 grid gap-3"
          onSubmit={(event) => void onCreateLoan(event)}
        >
          <Input id="loan-name" name="name" label="Loan name" required />
          <Input
            id="loan-principal"
            name="principal"
            label="Loan principal"
            inputMode="decimal"
            required
          />
          <Input
            id="loan-rate"
            name="rate"
            label="Annual interest percent"
            inputMode="decimal"
            required
          />
          <Input
            id="loan-payment"
            name="payment"
            label="Loan payment"
            inputMode="decimal"
            required
          />
          <Input
            id="loan-next-due"
            name="nextDueOn"
            label="Loan next due"
            type="date"
            required
          />
          <Button type="submit" disabled={pending}>
            Create loan
          </Button>
        </form>
      )}
      <PayoffPanel readOnly={readOnly} refreshKey={payoffRefreshKey} />
      <LongTermPanel readOnly={readOnly} />

      {loans && loans.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-3 text-sm">
          {loans.map((loan) => (
            <li key={loan.id}>
              {loan.name} · remaining{' '}
              {money(loan.remainingPrincipalMinor, loan.currency)}
              {loan.schedule
                .filter((payment) => payment.status === 'unpaid')
                .slice(0, 1)
                .map((payment) =>
                  readOnly ? null : (
                    <label
                      key={payment.id}
                      className="mt-2 flex flex-col gap-1"
                      htmlFor={`loan-link-${payment.id}`}
                    >
                      Link posted loan payment
                      <select
                        id={`loan-link-${payment.id}`}
                        className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3"
                        defaultValue=""
                        onChange={(event) => {
                          if (!event.target.value) {
                            return;
                          }
                          void postJson(
                            `/api/planning/loan-payments/${payment.id}/link`,
                            { transactionId: event.target.value },
                          );
                        }}
                      >
                        <option value="">Choose a posted row</option>
                        {transactions.map((transaction) => (
                          <option key={transaction.id} value={transaction.id}>
                            {transaction.payee || transaction.id}
                          </option>
                        ))}
                      </select>
                    </label>
                  ),
                )}
            </li>
          ))}
        </ul>
      ) : null}

      {cashFlow && cashFlow.months.length > 0 && !empty ? (
        <section className="mt-8" aria-labelledby="cash-flow-heading">
          <h3 id="cash-flow-heading" className="font-serif text-xl text-ink">
            Cash-flow
          </h3>
          <p className="mt-2 text-sm text-ink">
            Actual {money(cashFlow.startingSpendableMinor, currency)}
          </p>
          <p className="text-sm text-ink">
            Card liability {money(cashFlow.cardLiabilityMinor, currency)}
          </p>
          <ul className="mt-3 flex flex-col gap-1 text-sm">
            {cashFlow.months.map((month) => (
              <li key={month.month}>
                {month.month} · actual {money(month.actualStartMinor, currency)}{' '}
                · projected {money(month.projectedEndMinor, currency)}
              </li>
            ))}
          </ul>
          {(cashFlow.unconverted ?? []).length > 0 ? (
            <p className="mt-3 text-sm text-ink">
              {(cashFlow.unconverted ?? []).length} posted amount
              {(cashFlow.unconverted ?? []).length === 1 ? '' : 's'} could not
              convert without a stored FX snapshot.
            </p>
          ) : null}
        </section>
      ) : null}

      {safeToSpend && !empty ? (
        <section className="mt-8" aria-labelledby="planning-safe-heading">
          <h3
            id="planning-safe-heading"
            className="font-serif text-xl text-ink"
          >
            Full safe to spend
          </h3>
          <ul className="mt-3 flex flex-col gap-1 text-sm">
            <li>Unallocated {money(safeToSpend.unallocatedMinor, currency)}</li>
            <li>Reserved {money(safeToSpend.reservedMinor, currency)}</li>
            <li>
              Unpaid bills {money(safeToSpend.unpaidBillsMinor, currency)}
            </li>
            <li>
              Loan payments due{' '}
              {money(safeToSpend.loanPaymentsDueMinor, currency)}
            </li>
            <li>
              Goal contributions{' '}
              {money(safeToSpend.goalContributionsMinor, currency)}
            </li>
            <li>
              Covered by envelopes{' '}
              {money(safeToSpend.coveredByEnvelopeMinor, currency)}
            </li>
            <li>
              Planning commitments{' '}
              {money(safeToSpend.planningCommitmentsMinor, currency)}
            </li>
            <li>
              Safe to spend {money(safeToSpend.safeToSpendMinor, currency)}
            </li>
          </ul>
          {(safeToSpend.unconverted ?? []).length > 0 ? (
            <p className="mt-3 text-sm text-ink">
              {(safeToSpend.unconverted ?? []).length} posted amount
              {(safeToSpend.unconverted ?? []).length === 1 ? '' : 's'} could
              not convert without a stored FX snapshot.
            </p>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
