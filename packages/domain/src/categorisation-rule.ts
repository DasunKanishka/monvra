export type RuleCondition =
  | { kind: 'payee_equals'; value: string }
  | { kind: 'payee_contains'; value: string }
  | { kind: 'description_equals'; value: string }
  | { kind: 'description_contains'; value: string }
  | { kind: 'account'; accountId: string }
  | { kind: 'amount_range'; minMinor: number | null; maxMinor: number | null }
  | { kind: 'uncategorised' };

export type RuleAction =
  | { kind: 'set_merchant'; merchantId: string }
  | { kind: 'set_category'; categoryId: string }
  | { kind: 'add_tag'; tagId: string };

export type CategorisationRule = {
  id: string;
  priority: number;
  enabled: boolean;
  conditions: RuleCondition[];
  actions: RuleAction[];
};

export type RuleMatchInput = {
  payee: string;
  rawDescription: string;
  amountMinor: number;
  accountId: string;
  categoryId: string | null;
  reversed: boolean;
  kind:
    | 'income'
    | 'expense'
    | 'refund'
    | 'transfer'
    | 'card_payment'
    | 'opening_balance';
};

export type RuleSuggestion = {
  ruleId: string;
  merchantId: string | null;
  categoryId: string | null;
  tagId: string | null;
};

function normalise(value: string): string {
  return value.trim().toLowerCase();
}

function assertIntegerAmount(value: number | null): void {
  if (value !== null && !Number.isInteger(value)) {
    throw new Error('Amount must use integer minor units');
  }
}

function conditionMatches(
  condition: RuleCondition,
  input: RuleMatchInput,
): boolean {
  if (condition.kind === 'payee_equals') {
    return normalise(input.payee) === normalise(condition.value);
  }
  if (condition.kind === 'payee_contains') {
    return normalise(input.payee).includes(normalise(condition.value));
  }
  if (condition.kind === 'description_equals') {
    return normalise(input.rawDescription) === normalise(condition.value);
  }
  if (condition.kind === 'description_contains') {
    return normalise(input.rawDescription).includes(normalise(condition.value));
  }
  if (condition.kind === 'account') {
    return input.accountId === condition.accountId;
  }
  if (condition.kind === 'amount_range') {
    assertIntegerAmount(condition.minMinor);
    assertIntegerAmount(condition.maxMinor);
    if (!Number.isInteger(input.amountMinor)) {
      throw new Error('Amount must use integer minor units');
    }
    if (condition.minMinor !== null && input.amountMinor < condition.minMinor) {
      return false;
    }
    if (condition.maxMinor !== null && input.amountMinor > condition.maxMinor) {
      return false;
    }
    return true;
  }
  return input.categoryId === null;
}

export function ruleMatches(
  rule: CategorisationRule,
  input: RuleMatchInput,
): boolean {
  if (!rule.enabled || input.reversed || rule.conditions.length === 0) {
    return false;
  }
  return rule.conditions.every((condition) =>
    conditionMatches(condition, input),
  );
}

function categorySuggestionAllowed(kind: RuleMatchInput['kind']): boolean {
  return kind === 'income' || kind === 'expense' || kind === 'refund';
}

export function suggestFromRules(
  rules: CategorisationRule[],
  input: RuleMatchInput,
): RuleSuggestion | null {
  if (input.reversed) {
    return null;
  }
  const matching = rules
    .filter((rule) => ruleMatches(rule, input))
    .sort((left, right) => right.priority - left.priority);
  const rule = matching[0];
  if (!rule) {
    return null;
  }
  const suggestion: RuleSuggestion = {
    ruleId: rule.id,
    merchantId: null,
    categoryId: null,
    tagId: null,
  };
  for (const action of rule.actions) {
    if (action.kind === 'set_merchant') {
      suggestion.merchantId = action.merchantId;
    }
    if (
      action.kind === 'set_category' &&
      categorySuggestionAllowed(input.kind)
    ) {
      suggestion.categoryId = action.categoryId;
    }
    if (action.kind === 'add_tag') {
      suggestion.tagId = action.tagId;
    }
  }
  if (
    suggestion.merchantId === null &&
    suggestion.categoryId === null &&
    suggestion.tagId === null
  ) {
    return null;
  }
  return suggestion;
}
