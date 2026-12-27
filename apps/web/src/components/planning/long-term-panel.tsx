import { useEffect, useState, type FormEvent } from 'react';
import {
  elapsedSimulationYears,
  fillHistoricalAssumptions,
  percentilePaths,
  scoreGoalSuccess,
  scoreRetirementSuccess,
  suggestTenthPercentileGap,
  type HistoricalPoint,
  type LongTermDebt,
} from '@monvra/domain';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatMinor, parseMajorToMinor } from '../ledger/money';

type Scenario = {
  id: string;
  name: string;
  kind: 'goal' | 'retirement';
  runCurrency: string;
  targetAmountMinor: number | null;
  targetOn: string | null;
  retirementOn: string | null;
  retirementSpendingMinor: number | null;
  retirementIncomeMinor: number | null;
  planUntilOn: string | null;
  monthlyIncomeOverrideMinor: number | null;
  monthlySpendingOverrideMinor: number | null;
  returnBps: number;
  volatilityBps: number;
  inflationBps: number;
  seed: number;
};

type Snapshot = {
  scenario: Scenario;
  todayOn: string;
  endOn: string;
  pathCount: 1000;
  startPotMinor: number;
  unvaluedHoldings: Array<{ id: string; name: string }>;
  monthlyIncomeMinor: number;
  monthlySpendingMinor: number;
  retirementIncomeMinor: number;
  debts: LongTermDebt[];
  categorySpend: Array<{ name: string; amountMinor: number }>;
  historicalPoints: HistoricalPoint[];
  journal: null;
};

type RunResult = {
  scenarioId: string;
  currency: string;
  p10Minor: number;
  p50Minor: number;
  p90Minor: number;
  success: boolean;
  unvaluedHoldings: Array<{ id: string; name: string }>;
  suggestion: {
    extraMonthlyContributionMinor: number;
    incomeIncreaseMinor: number;
    spendingReductionMinor: number;
  };
  namedSpend: Array<{ name: string; amountMinor: number }>;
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

function parseInteger(value: string): number | null {
  if (!/^-?\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function LongTermPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null);
  const [kind, setKind] = useState<'goal' | 'retirement'>('goal');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [fillNote, setFillNote] = useState<string | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [returnBps, setReturnBps] = useState('');
  const [volatilityBps, setVolatilityBps] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = scenarios?.find((scenario) => scenario.id === editingId);

  async function load() {
    const response = await fetch('/api/planning/scenarios', {
      credentials: 'include',
    });
    if (!response.ok) {
      setScenarios([]);
      return;
    }
    const body = (await response.json()) as { scenarios: Scenario[] };
    setScenarios(body.scenarios);
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsedReturn = parseInteger(
      returnBps || String(form.get('returnBps') ?? ''),
    );
    const parsedVol = parseInteger(
      volatilityBps || String(form.get('volatilityBps') ?? ''),
    );
    const parsedInflation = parseInteger(
      String(form.get('inflationBps') ?? ''),
    );
    const seedRaw = String(form.get('seed') ?? '').trim();
    const seed = seedRaw === '' ? undefined : parseInteger(seedRaw);
    if (parsedReturn == null || parsedVol == null || parsedInflation == null) {
      setError(
        'Return, volatility, and inflation must use integer basis points.',
      );
      return;
    }
    if (seedRaw !== '' && seed == null) {
      setError('Seed must be an integer.');
      return;
    }
    const incomeOverrideRaw = String(form.get('incomeOverride') ?? '').trim();
    const spendingOverrideRaw = String(
      form.get('spendingOverride') ?? '',
    ).trim();
    const incomeOverride =
      incomeOverrideRaw === ''
        ? null
        : parseNonNegativeMajor(incomeOverrideRaw);
    const spendingOverride =
      spendingOverrideRaw === ''
        ? null
        : parseNonNegativeMajor(spendingOverrideRaw);
    if (
      (incomeOverrideRaw !== '' && incomeOverride == null) ||
      (spendingOverrideRaw !== '' && spendingOverride == null)
    ) {
      setError('Overrides must use currency minor units.');
      return;
    }

    const payload: Record<string, unknown> = {
      name: String(form.get('name') ?? ''),
      kind,
      returnBps: parsedReturn,
      volatilityBps: parsedVol,
      inflationBps: parsedInflation,
      monthlyIncomeOverrideMinor: incomeOverride,
      monthlySpendingOverrideMinor: spendingOverride,
    };
    if (seed != null) {
      payload.seed = seed;
    }
    if (kind === 'goal') {
      const target = parseMajorToMinor(String(form.get('target') ?? ''), 2);
      if (target == null) {
        setError('Goal target must use currency minor units.');
        return;
      }
      payload.targetAmountMinor = target;
      payload.targetOn = String(form.get('targetOn') ?? '');
    } else {
      const spending = parseNonNegativeMajor(
        String(form.get('retirementSpending') ?? ''),
      );
      const incomeRaw = String(form.get('retirementIncome') ?? '').trim();
      const income = incomeRaw === '' ? null : parseNonNegativeMajor(incomeRaw);
      if (spending == null || (incomeRaw !== '' && income == null)) {
        setError('Retirement amounts must use currency minor units.');
        return;
      }
      payload.retirementOn = String(form.get('retirementOn') ?? '');
      payload.retirementSpendingMinor = spending;
      payload.retirementIncomeMinor = income;
      payload.planUntilOn = String(form.get('planUntilOn') ?? '');
    }

    const formElement = event.currentTarget;
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        editingId
          ? `/api/planning/scenarios/${editingId}`
          : '/api/planning/scenarios',
        {
          method: editingId ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        setError('Could not save the scenario.');
        return;
      }
      formElement.reset();
      setReturnBps('');
      setVolatilityBps('');
      setFillNote(null);
      setEditingId(null);
      await load();
    } catch {
      setError('Could not save the scenario.');
    } finally {
      setPending(false);
    }
  }

  async function loadSnapshot(id: string): Promise<Snapshot | null> {
    const response = await fetch(`/api/planning/scenarios/${id}/snapshot`, {
      credentials: 'include',
    });
    if (!response.ok) {
      const body = (await response.json()) as { message?: string };
      setError(body.message ?? 'Could not run the scenario.');
      return null;
    }
    return (await response.json()) as Snapshot;
  }

  async function fillHistory(scenario: Scenario) {
    setError(null);
    setFillNote(null);
    const snapshot = await loadSnapshot(scenario.id);
    if (!snapshot) {
      return;
    }
    const filled = fillHistoricalAssumptions(snapshot.historicalPoints);
    if (filled.status === 'unavailable') {
      setFillNote(
        'Historical fill stays unavailable without enough stored prices.',
      );
      return;
    }
    setReturnBps(String(filled.returnBps));
    setVolatilityBps(String(filled.volatilityBps));
    setFillNote(
      'Filled return and volatility are past performance of recorded holdings, not expected future return.',
    );
  }

  async function runScenario(scenario: Scenario) {
    setError(null);
    setPending(true);
    try {
      const snapshot = await loadSnapshot(scenario.id);
      if (!snapshot) {
        return;
      }
      const pathInput = {
        seed: snapshot.scenario.seed,
        pathCount: 1000 as const,
        todayOn: snapshot.todayOn,
        endOn: snapshot.endOn,
        startPotMinor: snapshot.startPotMinor,
        monthlyIncomeMinor: snapshot.monthlyIncomeMinor,
        monthlySpendingMinor: snapshot.monthlySpendingMinor,
        returnBps: snapshot.scenario.returnBps,
        volatilityBps: snapshot.scenario.volatilityBps,
        inflationBps: snapshot.scenario.inflationBps,
        debts: snapshot.debts,
        kind: snapshot.scenario.kind,
      };
      if (
        snapshot.scenario.kind === 'retirement' &&
        snapshot.scenario.retirementOn &&
        snapshot.scenario.retirementSpendingMinor != null
      ) {
        Object.assign(pathInput, {
          retirementOn: snapshot.scenario.retirementOn,
          retirementIncomeMinor: snapshot.retirementIncomeMinor,
          retirementSpendingMinor: snapshot.scenario.retirementSpendingMinor,
        });
      }
      const paths = percentilePaths(pathInput);
      const last = paths.p10Minor.length - 1;
      const success =
        snapshot.scenario.kind === 'goal'
          ? scoreGoalSuccess({
              potMinor: paths.p10Minor[last] ?? 0,
              targetMinor: snapshot.scenario.targetAmountMinor ?? 0,
              inflationBps: snapshot.scenario.inflationBps,
              years: elapsedSimulationYears(paths.p10Minor.length),
            })
          : scoreRetirementSuccess({
              potsMinor: paths.p10Minor,
              retirementIncomeMinor: snapshot.retirementIncomeMinor,
            }).success;
      const suggestion = suggestTenthPercentileGap({
        ...pathInput,
        kind: snapshot.scenario.kind,
        ...(snapshot.scenario.targetAmountMinor != null
          ? { targetMinor: snapshot.scenario.targetAmountMinor }
          : {}),
      });
      setResult({
        scenarioId: scenario.id,
        currency: snapshot.scenario.runCurrency,
        p10Minor: paths.p10Minor[last] ?? 0,
        p50Minor: paths.p50Minor[last] ?? 0,
        p90Minor: paths.p90Minor[last] ?? 0,
        success,
        unvaluedHoldings: snapshot.unvaluedHoldings,
        suggestion,
        namedSpend: snapshot.categorySpend,
      });
    } catch {
      setError('Could not run the scenario.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mt-8" aria-labelledby="planning-long-term-heading">
      <h3
        id="planning-long-term-heading"
        className="font-serif text-xl text-ink"
      >
        Long-term scenarios
      </h3>
      <p className="mt-2 max-w-xl text-sm text-muted">
        Save a named goal or retirement scenario. The browser runs 1,000 seeded
        monthly paths from your books. Results are a simulation, not a guarantee
        and not advice.
      </p>
      {error ? (
        <p className="mt-3 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}
      {fillNote ? <p className="mt-3 text-sm text-ink">{fillNote}</p> : null}

      {scenarios && scenarios.length === 0 ? (
        <p className="mt-3 text-sm text-ink">No long-term scenarios yet.</p>
      ) : null}

      {!readOnly ? (
        <form
          key={editingId ?? 'new'}
          className="mt-4 flex max-w-md flex-col gap-3"
          onSubmit={onSave}
        >
          <Input
            id="scenario-name"
            name="name"
            label="Scenario name"
            defaultValue={editing?.name}
            required
          />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="scenario-kind"
          >
            Scenario kind
            <select
              id="scenario-kind"
              className="min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink"
              value={kind}
              onChange={(event) =>
                setKind(event.target.value as 'goal' | 'retirement')
              }
            >
              <option value="goal">Goal</option>
              <option value="retirement">Retirement</option>
            </select>
          </label>
          {kind === 'goal' ? (
            <>
              <Input
                id="scenario-goal-target"
                name="target"
                label="Goal target amount"
                inputMode="decimal"
                defaultValue={
                  editing?.targetAmountMinor != null
                    ? formatMinor(editing.targetAmountMinor, 2)
                    : undefined
                }
                required
              />
              <Input
                id="scenario-goal-target-on"
                name="targetOn"
                label="Goal target date"
                type="date"
                defaultValue={editing?.targetOn ?? undefined}
                required
              />
            </>
          ) : (
            <>
              <Input
                id="retirement-on"
                name="retirementOn"
                label="Retirement date"
                type="date"
                defaultValue={editing?.retirementOn ?? undefined}
                required
              />
              <Input
                id="retirement-spending"
                name="retirementSpending"
                label="Retirement monthly spending"
                inputMode="decimal"
                defaultValue={
                  editing?.retirementSpendingMinor != null
                    ? formatMinor(editing.retirementSpendingMinor, 2)
                    : undefined
                }
                required
              />
              <Input
                id="retirement-income"
                name="retirementIncome"
                label="Retirement monthly income"
                inputMode="decimal"
                defaultValue={
                  editing?.retirementIncomeMinor != null
                    ? formatMinor(editing.retirementIncomeMinor, 2)
                    : undefined
                }
              />
              <Input
                id="plan-until"
                name="planUntilOn"
                label="Plan until"
                type="date"
                defaultValue={editing?.planUntilOn ?? undefined}
                required
              />
            </>
          )}
          <Input
            id="scenario-return"
            name="returnBps"
            label="Expected annual return bps"
            inputMode="numeric"
            value={returnBps}
            onChange={(event) => setReturnBps(event.target.value)}
            required
          />
          <Input
            id="scenario-volatility"
            name="volatilityBps"
            label="Annual volatility bps"
            inputMode="numeric"
            value={volatilityBps}
            onChange={(event) => setVolatilityBps(event.target.value)}
            required
          />
          <Input
            id="scenario-inflation"
            name="inflationBps"
            label="Annual inflation bps"
            inputMode="numeric"
            defaultValue={editing ? String(editing.inflationBps) : undefined}
            required
          />
          <Input
            id="scenario-income-override"
            name="incomeOverride"
            label="Monthly income override"
            inputMode="decimal"
            defaultValue={
              editing?.monthlyIncomeOverrideMinor != null
                ? formatMinor(editing.monthlyIncomeOverrideMinor, 2)
                : undefined
            }
          />
          <Input
            id="scenario-spending-override"
            name="spendingOverride"
            label="Monthly spending override"
            inputMode="decimal"
            defaultValue={
              editing?.monthlySpendingOverrideMinor != null
                ? formatMinor(editing.monthlySpendingOverrideMinor, 2)
                : undefined
            }
          />
          <Input
            id="scenario-seed"
            name="seed"
            label="Scenario seed"
            inputMode="numeric"
            defaultValue={editing ? String(editing.seed) : undefined}
          />
          <Button type="submit" disabled={pending}>
            {editingId ? 'Update scenario' : 'Save scenario'}
          </Button>
        </form>
      ) : null}

      {scenarios && scenarios.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-3 text-sm">
          {scenarios.map((scenario) => (
            <li key={scenario.id} className="flex flex-col gap-2">
              <p className="text-ink">
                {scenario.name} · {scenario.kind} · seed {scenario.seed}
              </p>
              <div className="flex flex-wrap gap-2">
                {!readOnly ? (
                  <>
                    <Button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setEditingId(scenario.id);
                        setKind(scenario.kind);
                        setReturnBps(String(scenario.returnBps));
                        setVolatilityBps(String(scenario.volatilityBps));
                      }}
                    >
                      Edit {scenario.name}
                    </Button>
                    <Button
                      type="button"
                      disabled={pending}
                      onClick={() => void fillHistory(scenario)}
                    >
                      Fill {scenario.name} history
                    </Button>
                  </>
                ) : null}
                <Button
                  type="button"
                  disabled={pending}
                  onClick={() => void runScenario(scenario)}
                >
                  Run {scenario.name}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {result ? (
        <div className="mt-4 text-sm text-ink">
          <p>10th percentile {money(result.p10Minor, result.currency)}</p>
          <p>50th percentile {money(result.p50Minor, result.currency)}</p>
          <p>90th percentile {money(result.p90Minor, result.currency)}</p>
          <p>
            {result.success
              ? 'The 10th percentile meets this scenario.'
              : 'The 10th percentile does not meet this scenario.'}
          </p>
          <p>Results are a simulation, not a guarantee and not advice.</p>
          {result.unvaluedHoldings.length > 0 ? (
            <p>
              Unvalued holdings omitted from the pot:{' '}
              {result.unvaluedHoldings
                .map((holding) => holding.name)
                .join(', ')}
            </p>
          ) : null}
          <p>
            Calculated suggestion for the 10th percentile: extra monthly
            contribution{' '}
            {money(
              result.suggestion.extraMonthlyContributionMinor,
              result.currency,
            )}
            , income increase{' '}
            {money(result.suggestion.incomeIncreaseMinor, result.currency)},
            named spend reduction{' '}
            {money(result.suggestion.spendingReductionMinor, result.currency)}.
          </p>
          {result.namedSpend.length > 0 ? (
            <ul>
              {result.namedSpend.map((row) => (
                <li key={row.name}>
                  Named spend {row.name}{' '}
                  {money(row.amountMinor, result.currency)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
