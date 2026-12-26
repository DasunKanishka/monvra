import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { WriteGuard } from '../ui/write-guard';
import { formatMinor } from '../ledger/money';

type Merchant = {
  id: string;
  displayName: string;
  aliases: Array<{ id: string; matchText: string }>;
};

type Rule = {
  id: string;
  priority: number;
};

type Suggestion = {
  transactionId: string;
  payee: string;
  rawDescription: string;
  categoryId: string | null;
  suggestedMerchantId: string | null;
  suggestedCategoryId: string | null;
};

type Category = {
  id: string;
  name: string;
};

type Account = {
  id: string;
  name: string;
  kind: string;
  currency: string;
  balanceMinor: number;
};

type PostedExpense = {
  id: string;
  kind: string;
  payee: string;
  categoryId: string | null;
  reversed: boolean;
};

type HealthFactor = {
  id: string;
  available: boolean;
  resultBasisPoints: number | null;
  inputs: Record<string, number | null>;
};

type HealthScore = {
  status: 'available' | 'unavailable';
  scoreBasisPoints: number | null;
  factors: HealthFactor[];
};

type Insight = {
  kind: string;
  summary: string;
};

type AssistantAnswer = {
  status: string;
  label: string;
  amountMinor: number | null;
  currency: string;
  generative: string;
};

const FACTOR_LABEL: Record<string, string> = {
  savings_rate: 'Savings rate',
  emergency_fund: 'Emergency-fund coverage',
  debt_to_income: 'Debt-to-income',
  budget_adherence: 'Budget adherence',
  cash_flow_stability: 'Cash-flow stability',
};

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

export function IntelligencePanel({
  readOnly = false,
}: {
  readOnly?: boolean;
}) {
  const [merchants, setMerchants] = useState<Merchant[] | null>(null);
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [expenses, setExpenses] = useState<PostedExpense[]>([]);
  const [score, setScore] = useState<HealthScore | null>(null);
  const [insights, setInsights] = useState<Insight[] | null>(null);
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function load() {
    const [
      merchantResponse,
      ruleResponse,
      suggestionResponse,
      categoryResponse,
      accountResponse,
      transactionResponse,
      scoreResponse,
      insightResponse,
    ] = await Promise.all([
      fetch('/api/intelligence/merchants', { credentials: 'include' }),
      fetch('/api/intelligence/rules', { credentials: 'include' }),
      fetch('/api/intelligence/suggestions', { credentials: 'include' }),
      fetch('/api/ledger/categories', { credentials: 'include' }),
      fetch('/api/ledger/accounts', { credentials: 'include' }),
      fetch('/api/ledger/transactions', { credentials: 'include' }),
      fetch('/api/intelligence/health-score', { credentials: 'include' }),
      fetch('/api/intelligence/insights', { credentials: 'include' }),
    ]);
    if (merchantResponse.ok) {
      setMerchants(
        ((await merchantResponse.json()) as { merchants: Merchant[] })
          .merchants,
      );
    } else {
      setMerchants([]);
    }
    if (ruleResponse.ok) {
      setRules(((await ruleResponse.json()) as { rules: Rule[] }).rules);
    } else {
      setRules([]);
    }
    if (suggestionResponse.ok) {
      setSuggestions(
        ((await suggestionResponse.json()) as { suggestions: Suggestion[] })
          .suggestions,
      );
    } else {
      setSuggestions([]);
    }
    if (categoryResponse.ok) {
      setCategories(
        ((await categoryResponse.json()) as { categories: Category[] })
          .categories,
      );
    }
    if (accountResponse.ok) {
      setAccounts(
        ((await accountResponse.json()) as { accounts: Account[] }).accounts,
      );
    }
    if (transactionResponse.ok) {
      setExpenses(
        (
          (await transactionResponse.json()) as {
            transactions: PostedExpense[];
          }
        ).transactions.filter((row) => row.kind === 'expense' && !row.reversed),
      );
    }
    if (scoreResponse.ok) {
      setScore((await scoreResponse.json()) as HealthScore);
    } else {
      setScore({
        status: 'unavailable',
        scoreBasisPoints: null,
        factors: [],
      });
    }
    if (insightResponse.ok) {
      setInsights(
        ((await insightResponse.json()) as { insights: Insight[] }).insights,
      );
    } else {
      setInsights([]);
    }
  }

  useEffect(() => {
    void load();
    const refresh = () => {
      void load();
    };
    window.addEventListener('hashchange', refresh);
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => {
      window.removeEventListener('hashchange', refresh);
      window.removeEventListener('monvra:ledger-changed', refresh);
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
      setError(payload.message ?? 'Could not save intelligence records.');
      return false;
    }
    await load();
    return true;
  }

  async function createMerchant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ok = await postJson('/api/intelligence/merchants', {
      displayName: String(form.get('merchantName') ?? ''),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function createAlias(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const merchantId = String(form.get('aliasMerchantId') ?? '');
    const ok = await postJson(
      `/api/intelligence/merchants/${merchantId}/aliases`,
      {
        matchText: String(form.get('aliasMatch') ?? ''),
      },
    );
    if (ok) {
      formElement.reset();
    }
  }

  async function createRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const merchantId = String(form.get('ruleMerchantId') ?? '');
    const categoryId = String(form.get('ruleCategoryId') ?? '');
    const payeeContains = String(form.get('rulePayee') ?? '').trim();
    const ok = await postJson('/api/intelligence/rules', {
      priority: Number(form.get('rulePriority') ?? 1),
      uncategorised: true,
      ...(payeeContains ? { payeeContains } : {}),
      ...(merchantId ? { merchantId } : {}),
      ...(categoryId ? { categoryId } : {}),
    });
    if (ok) {
      formElement.reset();
    }
  }

  async function acceptMerchant(transactionId: string, merchantId: string) {
    await postJson(`/api/intelligence/transactions/${transactionId}/merchant`, {
      merchantId,
    });
  }

  async function acceptCategory(transactionId: string, categoryId: string) {
    await postJson(`/api/intelligence/transactions/${transactionId}/category`, {
      categoryId,
    });
  }

  async function askAssistant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const response = await fetch('/api/intelligence/assistant', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: String(form.get('assistantQuery') ?? '') }),
    });
    setPending(false);
    if (!response.ok) {
      setError('Could not answer that local query.');
      return;
    }
    setAnswer((await response.json()) as AssistantAnswer);
  }

  const cashAccount = accounts.find((account) => account.kind === 'cash');
  const empty =
    (merchants?.length ?? 0) === 0 &&
    (rules?.length ?? 0) === 0 &&
    (suggestions?.length ?? 0) === 0;

  return (
    <section
      id="intelligence"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Intelligence</h2>
      <p className="mt-2 max-w-2xl text-muted">
        Name merchants, review unapplied suggestions, and read labelled local
        figures. Accepting a category writes a reclassification and leaves cash
        balances unchanged. Generative answers stay unavailable.
      </p>
      {error ? (
        <p className="mt-3 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}

      {empty ? (
        <p className="mt-4 text-muted">
          No merchants, rules, or suggestions yet.
        </p>
      ) : null}

      {cashAccount ? (
        <p className="mt-4 text-sm text-ink">
          {cashAccount.name} · {cashAccount.currency} ·{' '}
          {formatMinor(cashAccount.balanceMinor, 2)}
        </p>
      ) : null}

      <WriteGuard readOnly={readOnly}>
        <form
          className="mt-4 grid gap-3 md:grid-cols-2"
          onSubmit={createMerchant}
        >
          <Input id="merchant-name" name="merchantName" label="Merchant name" />
          <div className="flex items-end">
            <Button type="submit" disabled={pending}>
              Create merchant
            </Button>
          </div>
        </form>
      </WriteGuard>

      {merchants && merchants.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          {merchants.map((merchant) => (
            <li key={merchant.id}>
              {merchant.displayName}
              {merchant.aliases.length > 0
                ? ` · ${merchant.aliases.map((alias) => alias.matchText).join(', ')}`
                : ''}
            </li>
          ))}
        </ul>
      ) : null}

      {merchants && merchants.length > 0 ? (
        <WriteGuard readOnly={readOnly}>
          <form
            className="mt-4 grid gap-3 md:grid-cols-2"
            onSubmit={createAlias}
          >
            <label
              className="flex flex-col gap-2 text-sm text-ink"
              htmlFor="alias-merchant"
            >
              Merchant
              <select
                id="alias-merchant"
                name="aliasMerchantId"
                className={selectClass}
                required
              >
                {merchants.map((merchant) => (
                  <option key={merchant.id} value={merchant.id}>
                    {merchant.displayName}
                  </option>
                ))}
              </select>
            </label>
            <Input id="alias-match" name="aliasMatch" label="Alias match" />
            <div className="flex items-end">
              <Button type="submit" disabled={pending}>
                Add alias
              </Button>
            </div>
          </form>
        </WriteGuard>
      ) : null}

      <WriteGuard readOnly={readOnly}>
        <form className="mt-6 grid gap-3 md:grid-cols-2" onSubmit={createRule}>
          <Input
            id="rule-priority"
            name="rulePriority"
            label="Rule priority"
            inputMode="numeric"
            defaultValue="10"
          />
          <Input id="rule-payee" name="rulePayee" label="Payee contains" />
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="rule-merchant"
          >
            Rule merchant
            <select
              id="rule-merchant"
              name="ruleMerchantId"
              className={selectClass}
            >
              <option value="">None</option>
              {(merchants ?? []).map((merchant) => (
                <option key={merchant.id} value={merchant.id}>
                  {merchant.displayName}
                </option>
              ))}
            </select>
          </label>
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="rule-category"
          >
            Rule category
            <select
              id="rule-category"
              name="ruleCategoryId"
              className={selectClass}
            >
              <option value="">None</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <Button type="submit" disabled={pending}>
              Create rule
            </Button>
          </div>
        </form>
      </WriteGuard>

      {expenses.length > 0 ? (
        <ul className="mt-6 flex flex-col gap-2 text-sm">
          {expenses.map((expense) => {
            const category = categories.find(
              (item) => item.id === expense.categoryId,
            );
            return (
              <li key={expense.id}>
                {expense.payee || 'Expense'} ·{' '}
                {category ? category.name : 'Uncategorised'}
              </li>
            );
          })}
        </ul>
      ) : null}

      {suggestions && suggestions.length > 0 ? (
        <ul className="mt-6 flex flex-col gap-4">
          {suggestions.map((suggestion) => {
            const merchant = merchants?.find(
              (item) => item.id === suggestion.suggestedMerchantId,
            );
            const category = categories.find(
              (item) => item.id === suggestion.suggestedCategoryId,
            );
            return (
              <li
                key={suggestion.transactionId}
                className="border-t border-line pt-3 text-sm"
              >
                <p>
                  {suggestion.payee || suggestion.rawDescription} · unapplied
                  suggestion
                </p>
                {suggestion.suggestedMerchantId && merchant && !readOnly ? (
                  <Button
                    className="mt-2"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      void acceptMerchant(
                        suggestion.transactionId,
                        suggestion.suggestedMerchantId!,
                      )
                    }
                  >
                    Accept merchant {merchant.displayName}
                  </Button>
                ) : null}
                {suggestion.suggestedCategoryId && category && !readOnly ? (
                  <Button
                    className="mt-2"
                    disabled={pending}
                    onClick={() =>
                      void acceptCategory(
                        suggestion.transactionId,
                        suggestion.suggestedCategoryId!,
                      )
                    }
                  >
                    Accept category {category.name}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-8">
        <h3 className="font-serif text-xl text-ink">Health score</h3>
        {score?.status === 'available' && score.scoreBasisPoints !== null ? (
          <p className="mt-2 text-sm text-ink">
            Explained score: {score.scoreBasisPoints} basis points
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">Health score unavailable.</p>
        )}
        {score && score.factors.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {score.factors.map((factor) => (
              <li key={factor.id}>
                {FACTOR_LABEL[factor.id] ?? factor.id}:{' '}
                {factor.available && factor.resultBasisPoints !== null
                  ? `${factor.resultBasisPoints} basis points`
                  : 'unavailable'}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-8">
        <h3 className="font-serif text-xl text-ink">Insights</h3>
        {insights && insights.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No local insights yet.</p>
        ) : null}
        {insights && insights.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {insights.map((insight) => (
              <li key={`${insight.kind}-${insight.summary}`}>
                {insight.summary}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <form className="mt-8 grid gap-3" onSubmit={askAssistant}>
        <Input
          id="assistant-query"
          name="assistantQuery"
          label="Assistant query"
        />
        <div>
          <Button type="submit" disabled={pending}>
            Ask assistant
          </Button>
        </div>
      </form>
      {answer ? (
        <p className="mt-3 text-sm text-ink">
          {answer.status === 'available' && answer.amountMinor !== null
            ? `Calculated ${formatMinor(answer.amountMinor, 2)} ${answer.currency}`
            : 'Calculated answer unavailable.'}{' '}
          Generative answers unavailable.
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted">
          Generative answers unavailable.
        </p>
      )}
    </section>
  );
}
