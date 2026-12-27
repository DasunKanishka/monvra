import {
  convertActualAmount,
  parseActualDate,
  parseFireflyAmount,
  parseFireflyDate,
} from './migration-amount.js';

export type MigrationAccountKind = 'bank' | 'cash' | 'credit_card';
export type MigrationTransactionKind =
  'income' | 'expense' | 'transfer' | 'opening_balance';

export type MigrationReportItem = {
  sourceKind: string;
  sourceId: string;
  reason: string;
  imported: boolean;
};

export type MigrationAccountDraft = {
  sourceId: string;
  name: string;
  kind: MigrationAccountKind;
  currency: string;
  archived: boolean;
};

export type MigrationCategoryDraft = {
  sourceId: string;
  name: string;
  kind: 'income' | 'expense';
};

export type MigrationSplitDraft = {
  categorySourceId: string | null;
  amountMinor: number;
};

export type MigrationTransactionDraft = {
  sourceId: string;
  postedOn: string;
  amountMinor: number;
  currency: string;
  description: string;
  kind: MigrationTransactionKind;
  accountSourceId: string;
  toAccountSourceId: string | null;
  categorySourceId: string | null;
  notes: string;
  cleared: boolean;
  reconciled: boolean;
  tagNames: string[];
  splits: MigrationSplitDraft[];
};

export type MigrationBudgetDraft = {
  name: string;
  startOn: string;
  endOn: string;
  amountMinor: number;
  currency: string;
  categorySourceId: string | null;
};

export type MigrationTagDraft = {
  name: string;
};

export type MigrationDraft = {
  accounts: MigrationAccountDraft[];
  categories: MigrationCategoryDraft[];
  transactions: MigrationTransactionDraft[];
  budgets: MigrationBudgetDraft[];
  tags: MigrationTagDraft[];
  report: MigrationReportItem[];
};

export type ActualAccountRow = {
  id: string;
  name: string;
  type: string | null;
  closed: boolean;
  tombstone: boolean;
};

export type ActualCategoryRow = {
  id: string;
  name: string;
  isIncome: boolean;
  tombstone: boolean;
};

export type ActualPayeeRow = {
  id: string;
  name: string;
  tombstone: boolean;
};

export type ActualTransactionRow = {
  id: string;
  date: number;
  accountId: string;
  amountTimes100: number;
  categoryId: string | null;
  payeeId: string | null;
  notes: string;
  transferId: string | null;
  parentId: string | null;
  isParent: boolean;
  isChild: boolean;
  startingBalance: boolean;
  cleared: boolean;
  reconciled: boolean;
  tombstone: boolean;
};

export type ActualBudgetRow = {
  month: string;
  categoryId: string;
  amountTimes100: number;
};

export type ActualTagRow = {
  id: string;
  name: string;
  tombstone: boolean;
};

export type ActualNamedRow = {
  id: string;
  name: string;
};

export type ActualExportRows = {
  defaultCurrency: string | null;
  fallbackCurrency: string;
  accounts: ActualAccountRow[];
  categories: ActualCategoryRow[];
  payees: ActualPayeeRow[];
  transactions: ActualTransactionRow[];
  budgets: ActualBudgetRow[];
  tags: ActualTagRow[];
  rules: ActualNamedRow[];
  schedules: ActualNamedRow[];
};

export type FireflyTransactionRow = {
  type: string;
  currency_code: string;
  amount: string;
  date: string;
  description: string;
  source_name: string;
  source_type: string;
  destination_name: string;
  destination_type: string;
  category: string;
  budget: string;
  bill: string;
  tags: string;
  notes: string;
};

export type FireflyAccountRow = {
  name: string;
  type: string;
  currency_code: string;
  active: string;
  role: string;
};

export type FireflyCategoryRow = {
  name: string;
};

export type FireflyBudgetRow = {
  name: string;
  start_date: string;
  end_date: string;
  currency_code: string;
  amount: string;
};

export type FireflyTagRow = {
  tag: string;
};

export type FireflyExportRows = {
  fallbackCurrency: string;
  transactions: FireflyTransactionRow[];
  accounts?: FireflyAccountRow[];
  categories?: FireflyCategoryRow[];
  budgets?: FireflyBudgetRow[];
  tags?: FireflyTagRow[];
  bills?: Array<{ name: string }>;
  piggies?: Array<{ name: string }>;
  rules?: Array<{ title: string }>;
  recurring?: Array<{ title: string }>;
};

function report(
  items: MigrationReportItem[],
  sourceKind: string,
  sourceId: string,
  reason: string,
): void {
  items.push({ sourceKind, sourceId, reason, imported: false });
}

function actualAccountKind(
  type: string | null,
  name: string,
): MigrationAccountKind {
  const haystack = `${type ?? ''} ${name}`.toLowerCase();
  if (haystack.includes('credit')) {
    return 'credit_card';
  }
  if (haystack.includes('cash')) {
    return 'cash';
  }
  return 'bank';
}

function fireflyAccountKind(
  type: string,
  role: string,
  name: string,
): MigrationAccountKind | null {
  const haystack = `${type} ${role} ${name}`.toLowerCase();
  if (haystack.includes('loan') || haystack.includes('mortgage')) {
    return null;
  }
  if (haystack.includes('credit')) {
    return 'credit_card';
  }
  if (
    type.toLowerCase().includes('expense') ||
    type.toLowerCase().includes('revenue')
  ) {
    return null;
  }
  if (haystack.includes('cash')) {
    return 'cash';
  }
  if (
    type.toLowerCase().includes('asset') ||
    type.toLowerCase().includes('liabilit')
  ) {
    return type.toLowerCase().includes('liabilit') ? null : 'bank';
  }
  return 'bank';
}

function requireCurrency(
  sourceCurrency: string | null | undefined,
  fallbackCurrency: string,
): string {
  const currency = (sourceCurrency ?? '').trim() || fallbackCurrency;
  if (!currency) {
    throw new Error('Migration currency is missing');
  }
  return currency;
}

export function mapActualExport(input: ActualExportRows): MigrationDraft {
  const currency = requireCurrency(
    input.defaultCurrency,
    input.fallbackCurrency,
  );
  const reportItems: MigrationReportItem[] = [];
  const accounts: MigrationAccountDraft[] = [];
  const categories: MigrationCategoryDraft[] = [];
  const tags: MigrationTagDraft[] = [];
  const budgets: MigrationBudgetDraft[] = [];
  const transactions: MigrationTransactionDraft[] = [];

  for (const account of input.accounts) {
    if (account.tombstone) {
      report(reportItems, 'account', account.id, 'tombstoned');
      continue;
    }
    accounts.push({
      sourceId: account.id,
      name: account.name,
      kind: actualAccountKind(account.type, account.name),
      currency,
      archived: account.closed,
    });
  }

  for (const category of input.categories) {
    if (category.tombstone) {
      report(reportItems, 'category', category.id, 'tombstoned');
      continue;
    }
    categories.push({
      sourceId: category.id,
      name: category.name,
      kind: category.isIncome ? 'income' : 'expense',
    });
  }

  for (const tag of input.tags) {
    if (tag.tombstone) {
      report(reportItems, 'tag', tag.id, 'tombstoned');
      continue;
    }
    tags.push({ name: tag.name });
  }

  const payeeName = new Map(
    input.payees
      .filter((payee) => !payee.tombstone)
      .map((payee) => [payee.id, payee.name]),
  );
  const childrenByParent = new Map<string, ActualTransactionRow[]>();
  for (const row of input.transactions) {
    if (row.tombstone) {
      report(reportItems, 'transaction', row.id, 'tombstoned');
      continue;
    }
    if (row.isChild && row.parentId) {
      const children = childrenByParent.get(row.parentId) ?? [];
      children.push(row);
      childrenByParent.set(row.parentId, children);
    }
  }

  const consumedTransfers = new Set<string>();
  for (const row of input.transactions) {
    if (row.tombstone || row.isChild) {
      continue;
    }
    const postedOn = parseActualDate(row.date);
    const amountMinor = convertActualAmount({
      amountTimes100: row.amountTimes100,
      currency,
    });
    if (!postedOn) {
      throw new Error('Migration date is invalid');
    }
    if (amountMinor === null) {
      throw new Error('Migration amount is invalid');
    }

    if (row.transferId) {
      if (consumedTransfers.has(row.id)) {
        continue;
      }
      const other = input.transactions.find(
        (candidate) => candidate.id === row.transferId && !candidate.tombstone,
      );
      if (!other) {
        throw new Error('Migration transfer is incomplete');
      }
      consumedTransfers.add(row.id);
      consumedTransfers.add(other.id);
      const outbound = amountMinor < 0 ? row : other;
      const inbound = amountMinor < 0 ? other : row;
      const outboundAmount = convertActualAmount({
        amountTimes100: outbound.amountTimes100,
        currency,
      });
      if (outboundAmount === null) {
        throw new Error('Migration amount is invalid');
      }
      transactions.push({
        sourceId: outbound.id,
        postedOn,
        amountMinor: outboundAmount,
        currency,
        description: 'Transfer',
        kind: 'transfer',
        accountSourceId: outbound.accountId,
        toAccountSourceId: inbound.accountId,
        categorySourceId: null,
        notes: outbound.notes,
        cleared: outbound.cleared,
        reconciled: outbound.reconciled,
        tagNames: [],
        splits: [],
      });
      continue;
    }

    const description =
      (row.payeeId ? payeeName.get(row.payeeId) : null) ?? 'Imported';
    if (row.startingBalance) {
      transactions.push({
        sourceId: row.id,
        postedOn,
        amountMinor,
        currency,
        description,
        kind: 'opening_balance',
        accountSourceId: row.accountId,
        toAccountSourceId: null,
        categorySourceId: null,
        notes: row.notes,
        cleared: row.cleared,
        reconciled: row.reconciled,
        tagNames: [],
        splits: [],
      });
      continue;
    }

    const children = row.isParent ? (childrenByParent.get(row.id) ?? []) : [];
    const splits: MigrationSplitDraft[] = [];
    for (const child of children) {
      const childAmount = convertActualAmount({
        amountTimes100: child.amountTimes100,
        currency,
      });
      if (childAmount === null) {
        throw new Error('Migration amount is invalid');
      }
      splits.push({
        categorySourceId: child.categoryId,
        amountMinor: childAmount,
      });
    }

    transactions.push({
      sourceId: row.id,
      postedOn,
      amountMinor,
      currency,
      description,
      kind: amountMinor < 0 ? 'expense' : 'income',
      accountSourceId: row.accountId,
      toAccountSourceId: null,
      categorySourceId: row.categoryId,
      notes: row.notes,
      cleared: row.cleared,
      reconciled: row.reconciled,
      tagNames: [],
      splits,
    });
  }

  for (const budget of input.budgets) {
    const amountMinor = convertActualAmount({
      amountTimes100: budget.amountTimes100,
      currency,
    });
    if (amountMinor === null) {
      throw new Error('Migration amount is invalid');
    }
    budgets.push({
      name: budget.categoryId,
      startOn: `${budget.month}-01`,
      endOn: `${budget.month}-01`,
      amountMinor,
      currency,
      categorySourceId: budget.categoryId,
    });
  }

  for (const rule of input.rules) {
    report(reportItems, 'rule', rule.id, 'unsupported');
  }
  for (const schedule of input.schedules) {
    report(reportItems, 'schedule', schedule.id, 'unsupported');
  }

  return {
    accounts,
    categories,
    transactions,
    budgets,
    tags,
    report: reportItems,
  };
}

function splitTags(value: string): string[] {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

function ensureAccount(
  accounts: MigrationAccountDraft[],
  reportItems: MigrationReportItem[],
  input: {
    name: string;
    type: string;
    role: string;
    currency: string;
    archived: boolean;
  },
): string | null {
  const existing = accounts.find((account) => account.name === input.name);
  if (existing) {
    return existing.sourceId;
  }
  const kind = fireflyAccountKind(input.type, input.role, input.name);
  if (!kind) {
    report(reportItems, 'account', input.name, 'unsupported account type');
    return null;
  }
  accounts.push({
    sourceId: input.name,
    name: input.name,
    kind,
    currency: input.currency,
    archived: input.archived,
  });
  return input.name;
}

export function mapFireflyExport(input: FireflyExportRows): MigrationDraft {
  const reportItems: MigrationReportItem[] = [];
  const accounts: MigrationAccountDraft[] = [];
  const categories: MigrationCategoryDraft[] = [];
  const tags: MigrationTagDraft[] = [];
  const budgets: MigrationBudgetDraft[] = [];
  const transactions: MigrationTransactionDraft[] = [];
  const categoryUse = new Map<string, Set<'income' | 'expense'>>();

  for (const account of input.accounts ?? []) {
    ensureAccount(accounts, reportItems, {
      name: account.name,
      type: account.type,
      role: account.role,
      currency: requireCurrency(account.currency_code, input.fallbackCurrency),
      archived: account.active === 'false' || account.active === '0',
    });
  }

  for (const row of input.transactions) {
    const currency = requireCurrency(row.currency_code, input.fallbackCurrency);
    const postedOn = parseFireflyDate(row.date);
    const parsedAmount = parseFireflyAmount({
      amount: row.amount,
      currency,
    });
    if (!postedOn) {
      throw new Error('Migration date is invalid');
    }
    if (parsedAmount === null) {
      throw new Error('Migration amount is invalid');
    }

    const type = row.type.trim().toLowerCase();
    const tagNames = splitTags(row.tags);
    for (const tagName of tagNames) {
      if (!tags.some((tag) => tag.name === tagName)) {
        tags.push({ name: tagName });
      }
    }
    if (row.bill.trim()) {
      report(reportItems, 'bill', row.bill.trim(), 'unsupported');
    }

    if (type === 'transfer') {
      const fromId = ensureAccount(accounts, reportItems, {
        name: row.source_name,
        type: row.source_type,
        role: '',
        currency,
        archived: false,
      });
      const toId = ensureAccount(accounts, reportItems, {
        name: row.destination_name,
        type: row.destination_type,
        role: '',
        currency,
        archived: false,
      });
      if (!fromId || !toId) {
        throw new Error('Migration account is unsupported');
      }
      transactions.push({
        sourceId: `${row.date}:${row.description}:${row.amount}`,
        postedOn,
        amountMinor: parsedAmount > 0 ? -parsedAmount : parsedAmount,
        currency,
        description: row.description,
        kind: 'transfer',
        accountSourceId: fromId,
        toAccountSourceId: toId,
        categorySourceId: null,
        notes: row.notes,
        cleared: true,
        reconciled: false,
        tagNames,
        splits: [],
      });
      continue;
    }

    const opening = type === 'opening balance';
    const income = type === 'deposit';
    const expense = type === 'withdrawal';
    if (!opening && !income && !expense) {
      report(reportItems, 'transaction', row.description, 'unsupported type');
      continue;
    }

    const accountName =
      income || opening
        ? row.destination_name || row.source_name
        : row.source_name;
    const accountType =
      income || opening
        ? row.destination_type || row.source_type
        : row.source_type;
    const accountId = ensureAccount(accounts, reportItems, {
      name: accountName,
      type: accountType,
      role: '',
      currency,
      archived: false,
    });
    if (!accountId) {
      throw new Error('Migration account is unsupported');
    }

    const amountMinor = expense
      ? parsedAmount > 0
        ? -parsedAmount
        : parsedAmount
      : parsedAmount < 0
        ? -parsedAmount
        : parsedAmount;
    const categoryName = row.category.trim();
    if (categoryName) {
      const uses = categoryUse.get(categoryName) ?? new Set();
      uses.add(income ? 'income' : 'expense');
      categoryUse.set(categoryName, uses);
    }

    transactions.push({
      sourceId: `${row.date}:${row.description}:${row.amount}`,
      postedOn,
      amountMinor: opening
        ? amountMinor
        : income
          ? Math.abs(amountMinor)
          : -Math.abs(amountMinor),
      currency,
      description: row.description,
      kind: opening ? 'opening_balance' : income ? 'income' : 'expense',
      accountSourceId: accountId,
      toAccountSourceId: null,
      categorySourceId: categoryName || null,
      notes: row.notes,
      cleared: true,
      reconciled: false,
      tagNames,
      splits: [],
    });
  }

  for (const category of input.categories ?? []) {
    if (!categoryUse.has(category.name)) {
      report(reportItems, 'category', category.name, 'unused category');
    }
  }
  for (const [name, uses] of categoryUse) {
    if (uses.size !== 1) {
      report(reportItems, 'category', name, 'used as both income and expense');
      continue;
    }
    categories.push({
      sourceId: name,
      name,
      kind: uses.has('income') ? 'income' : 'expense',
    });
  }

  if (!input.budgets) {
    report(reportItems, 'budget', 'missing', 'Firefly budgets CSV omitted');
  } else {
    for (const budget of input.budgets) {
      const currency = requireCurrency(
        budget.currency_code,
        input.fallbackCurrency,
      );
      const amountMinor = parseFireflyAmount({
        amount: budget.amount,
        currency,
      });
      const startOn = parseFireflyDate(budget.start_date);
      const endOn = parseFireflyDate(budget.end_date);
      if (amountMinor === null || !startOn || !endOn) {
        throw new Error('Migration amount is invalid');
      }
      budgets.push({
        name: budget.name,
        startOn,
        endOn,
        amountMinor: Math.abs(amountMinor),
        currency,
        categorySourceId: null,
      });
    }
  }

  for (const tag of input.tags ?? []) {
    if (!tags.some((existing) => existing.name === tag.tag)) {
      tags.push({ name: tag.tag });
    }
  }
  for (const bill of input.bills ?? []) {
    report(reportItems, 'bill', bill.name, 'unsupported');
  }
  for (const piggy of input.piggies ?? []) {
    report(reportItems, 'piggy_bank', piggy.name, 'unsupported');
  }
  for (const rule of input.rules ?? []) {
    report(reportItems, 'rule', rule.title, 'unsupported');
  }
  for (const recurring of input.recurring ?? []) {
    report(reportItems, 'recurring', recurring.title, 'unsupported');
  }

  return {
    accounts,
    categories,
    transactions,
    budgets,
    tags,
    report: reportItems,
  };
}
