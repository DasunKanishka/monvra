import {
  answerAssistantQuery,
  budgetAdherenceFactor,
  buildReclassificationJournal,
  canReclassifyCategory,
  cashFlowStabilityFactor,
  debtToIncomeFactor,
  deriveInsights,
  emergencyFundFactor,
  healthScore,
  matchMerchantAlias,
  parseAssistantQuery,
  savingsRateFactor,
  suggestFromRules,
  type CategorisationRule,
  type RuleAction,
  type RuleCondition,
  type RuleMatchInput,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { asDateOnly } from './fx.js';
import { ensureSystemAccounts, persistPostedJournal } from './ledger.js';
import { loadOwnerBudgetSignals } from './budgeting.js';
import { loadOwnerSafeToSpend } from './planning.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const merchantCreateSchema = z.object({
  displayName: z.string().trim().min(1),
});

const aliasCreateSchema = z.object({
  matchText: z.string().trim().min(1),
});

const ruleCreateSchema = z.object({
  priority: z.number().int(),
  payeeEquals: z.string().trim().min(1).optional(),
  payeeContains: z.string().trim().min(1).optional(),
  descriptionEquals: z.string().trim().min(1).optional(),
  descriptionContains: z.string().trim().min(1).optional(),
  accountId: z.string().min(1).optional(),
  minMinor: z.number().int().optional(),
  maxMinor: z.number().int().optional(),
  uncategorised: z.boolean().optional(),
  merchantId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  tagId: z.string().min(1).optional(),
});

const acceptMerchantSchema = z.object({
  merchantId: z.string().min(1),
});

const acceptCategorySchema = z.object({
  categoryId: z.string().min(1),
  splitId: z.string().min(1).optional(),
});

const assistantSchema = z.object({
  query: z.string().trim().min(1),
});

const keepSuggestionSchema = z
  .object({
    categoryId: z.string().min(1).optional(),
    merchantId: z.string().min(1).optional(),
  })
  .refine((value) => Boolean(value.categoryId || value.merchantId));

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Value exceeds safe integer range');
  }
  return parsed;
}

async function audit(
  database: Pool,
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  workspaceId?: string,
): Promise<void> {
  const scopedWorkspaceId = await workspaceIdForActor(
    database,
    userId,
    workspaceId,
  );
  await database.query(
    `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      crypto.randomUUID(),
      userId,
      scopedWorkspaceId,
      userId,
      action,
      entityType,
      entityId,
    ],
  );
}

function kindFromSource(
  source: string,
  transferId: string | null,
): RuleMatchInput['kind'] {
  if (transferId || source === 'transfer') {
    return 'transfer';
  }
  if (
    source === 'income' ||
    source === 'expense' ||
    source === 'refund' ||
    source === 'card_payment' ||
    source === 'opening_balance'
  ) {
    return source;
  }
  return 'expense';
}

function todayOn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

function monthStart(dateOn: string): string {
  return `${dateOn.slice(0, 7)}-01`;
}

function addMonths(dateOn: string, delta: number): string {
  const year = Number(dateOn.slice(0, 4));
  const month = Number(dateOn.slice(5, 7)) + delta;
  const shifted = new Date(Date.UTC(year, month - 1, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function monthEnd(startOn: string): string {
  const next = addMonths(startOn, 1);
  const end = new Date(`${next}T00:00:00Z`);
  end.setUTCDate(0);
  return end.toISOString().slice(0, 10);
}

async function ownerPrefs(database: Pool, userId: string) {
  const preference = await database.query<{
    primaryCurrency: string;
    timeZone: string;
  }>('SELECT "primaryCurrency", "timeZone" FROM "user" WHERE id = $1', [
    userId,
  ]);
  const timeZone = preference.rows[0]?.timeZone ?? 'Asia/Colombo';
  return {
    currency: preference.rows[0]?.primaryCurrency ?? 'LKR',
    timeZone,
    todayOn: todayOn(timeZone),
  };
}

export async function loadOwnerRules(
  database: Pool,
  userId: string,
  workspaceId?: string,
): Promise<CategorisationRule[]> {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const rules = await database.query<{
    id: string;
    priority: number;
    enabled: boolean;
  }>(
    `SELECT id, priority, enabled FROM "categorisation_rule"
     WHERE "workspaceId" = $1 ORDER BY priority DESC, id`,
    [workspaceId],
  );
  const conditions = await database.query<{
    ruleId: string;
    kind: RuleCondition['kind'];
    matchText: string;
    accountId: string | null;
    minMinor: string | number | null;
    maxMinor: string | number | null;
  }>(
    `SELECT "ruleId", kind, "matchText", "accountId", "minMinor", "maxMinor"
     FROM "categorisation_rule_condition" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const actions = await database.query<{
    ruleId: string;
    kind: RuleAction['kind'];
    merchantId: string | null;
    categoryId: string | null;
    tagId: string | null;
  }>(
    `SELECT "ruleId", kind, "merchantId", "categoryId", "tagId"
     FROM "categorisation_rule_action" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  return rules.rows.map((rule) => ({
    id: rule.id,
    priority: rule.priority,
    enabled: Boolean(rule.enabled),
    conditions: conditions.rows
      .filter((condition) => condition.ruleId === rule.id)
      .map((condition) => {
        if (condition.kind === 'account') {
          return {
            kind: 'account' as const,
            accountId: condition.accountId ?? '',
          };
        }
        if (condition.kind === 'amount_range') {
          return {
            kind: 'amount_range' as const,
            minMinor:
              condition.minMinor === null
                ? null
                : asSafeInteger(condition.minMinor),
            maxMinor:
              condition.maxMinor === null
                ? null
                : asSafeInteger(condition.maxMinor),
          };
        }
        if (condition.kind === 'uncategorised') {
          return { kind: 'uncategorised' as const };
        }
        return { kind: condition.kind, value: condition.matchText };
      }),
    actions: actions.rows
      .filter((action) => action.ruleId === rule.id)
      .flatMap((action): RuleAction[] => {
        if (action.kind === 'set_merchant' && action.merchantId) {
          return [
            { kind: 'set_merchant' as const, merchantId: action.merchantId },
          ];
        }
        if (action.kind === 'set_category' && action.categoryId) {
          return [
            { kind: 'set_category' as const, categoryId: action.categoryId },
          ];
        }
        if (action.kind === 'add_tag' && action.tagId) {
          return [{ kind: 'add_tag' as const, tagId: action.tagId }];
        }
        return [];
      }),
  }));
}

export async function suggestForImportLine(
  database: Pool,
  userId: string,
  input: {
    description: string;
    amountMinor: number;
    accountId: string;
    categoryId: string | null;
  },
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const rules = await loadOwnerRules(database, userId, workspaceId);
  const aliases = await database.query<{
    merchantId: string;
    matchText: string;
  }>(
    'SELECT "merchantId", "matchText" FROM "merchant_alias" WHERE "workspaceId" = $1',
    [workspaceId],
  );
  const suggestion = suggestFromRules(rules, {
    payee: input.description,
    rawDescription: input.description,
    amountMinor: Math.abs(input.amountMinor),
    accountId: input.accountId,
    categoryId: input.categoryId,
    reversed: false,
    kind: input.amountMinor > 0 ? 'income' : 'expense',
  });
  return {
    suggestedMerchantId:
      suggestion?.merchantId ??
      matchMerchantAlias(aliases.rows, input.description, input.description),
    suggestedCategoryId: suggestion?.categoryId ?? null,
  };
}

async function loadPostedRows(database: Pool, workspaceId: string) {
  const rows = await database.query<{
    id: string;
    journalId: string;
    date: string;
    source: string;
    transferId: string | null;
    accountId: string;
    categoryId: string | null;
    payee: string;
    rawDescription: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    reversed: boolean;
  }>(
    `SELECT t.id, t."journalId", j.date::text AS date, j.source, t."transferId",
            t."financialAccountId" AS "accountId", t."categoryId", t.payee,
            t."rawDescription", t."originalAmountMinor", t."originalCurrency", t.reversed
     FROM "ledger_transaction" t
     INNER JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t."workspaceId" = $1
     ORDER BY j.date, t.id`,
    [workspaceId],
  );
  return rows.rows.map((row) => ({
    ...row,
    date: row.date.slice(0, 10),
    amountMinor: asSafeInteger(row.originalAmountMinor),
    kind: kindFromSource(row.source, row.transferId),
  }));
}

async function categoryAccountId(
  database: Pool,
  workspaceId: string,
  categoryId: string | null,
  kind: 'income' | 'expense',
): Promise<string | undefined> {
  if (categoryId) {
    const category = await database.query<{ ledgerAccountId: string }>(
      'SELECT "ledgerAccountId" FROM "category" WHERE id = $1 AND "workspaceId" = $2 AND kind = $3',
      [categoryId, workspaceId, kind],
    );
    return category.rows[0]?.ledgerAccountId;
  }
  const system = await database.query<{ id: string }>(
    'SELECT id FROM "ledger_account" WHERE "workspaceId" = $1 AND "systemKey" = $2',
    [
      workspaceId,
      kind === 'income' ? 'uncategorised_income' : 'uncategorised_expense',
    ],
  );
  return system.rows[0]?.id;
}

export async function loadOwnerIntelligenceExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
): Promise<Record<string, unknown>> {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const merchants = await database.query(
    `SELECT id, "displayName", archived FROM merchant WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  const aliases = await database.query(
    `SELECT id, "merchantId", "matchText" FROM "merchant_alias" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const rules = await database.query(
    `SELECT id, priority, enabled FROM "categorisation_rule" WHERE "workspaceId" = $1 ORDER BY priority DESC`,
    [workspaceId],
  );
  const conditions = await database.query(
    `SELECT id, "ruleId", kind, "matchText", "accountId", "minMinor", "maxMinor"
     FROM "categorisation_rule_condition" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const actions = await database.query(
    `SELECT id, "ruleId", kind, "merchantId", "categoryId", "tagId"
     FROM "categorisation_rule_action" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const links = await database.query(
    `SELECT id, "transactionId", "merchantId" FROM "transaction_merchant" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const corrections = await database.query(
    `SELECT id, "transactionId", "fromCategoryId", "toCategoryId", "journalId"
     FROM "category_correction" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const snapshots = await database.query(
    `SELECT id, "scoredOn", "scoreBps", explanation FROM "health_score_snapshot"
     WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  return {
    merchants: merchants.rows,
    merchantAliases: aliases.rows,
    categorisationRules: rules.rows,
    categorisationRuleConditions: conditions.rows,
    categorisationRuleActions: actions.rows,
    transactionMerchants: links.rows,
    categoryCorrections: corrections.rows,
    healthScoreSnapshots: snapshots.rows.map((row) => ({
      ...row,
      scoredOn: asDateOnly(row.scoredOn as Date | string),
    })),
  };
}

export function registerIntelligenceRoutes(
  app: Hono,
  deps: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
) {
  const { database, requireEnrolledSession } = deps;

  async function gate(
    c: { req: { raw: { headers: Headers } } },
    write = false,
  ) {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result;
    }
    if (!database) {
      return {
        error: jsonError('not_found', 'Intelligence is unavailable', 404),
      };
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Intelligence is unavailable', 404),
      write,
    );
    if ('error' in access) {
      return { error: access.error };
    }
    return { session: result.session, database, access: access.access };
  }

  app.get('/api/intelligence/merchants', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const merchants = await gated.database.query(
      `SELECT id, "displayName", archived FROM merchant WHERE "workspaceId" = $1 ORDER BY "displayName"`,
      [gated.access.workspaceId],
    );
    const aliases = await gated.database.query(
      `SELECT id, "merchantId", "matchText" FROM "merchant_alias" WHERE "workspaceId" = $1`,
      [gated.access.workspaceId],
    );
    return c.json({
      merchants: merchants.rows.map((merchant) => ({
        ...merchant,
        aliases: aliases.rows.filter(
          (alias: { merchantId: string }) => alias.merchantId === merchant.id,
        ),
      })),
    });
  });

  app.post('/api/intelligence/merchants', async (c) => {
    const gated = await gate(c, true);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = merchantCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_merchant', 'Merchant is invalid', 400);
    }
    const id = crypto.randomUUID();
    await gated.database.query(
      `INSERT INTO merchant (id, "userId", "workspaceId", "displayName") VALUES ($1, $2, $3, $4)`,
      [
        id,
        gated.session.user.id,
        gated.access.workspaceId,
        parsed.data.displayName,
      ],
    );
    await audit(
      gated.database,
      gated.session.user.id,
      'merchant.create',
      'merchant',
      id,
      gated.access.workspaceId,
    );
    return c.json({
      id,
      displayName: parsed.data.displayName,
      archived: false,
    });
  });

  app.post('/api/intelligence/merchants/:id/aliases', async (c) => {
    const gated = await gate(c, true);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = aliasCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_alias', 'Alias is invalid', 400);
    }
    const merchant = await gated.database.query(
      'SELECT id FROM merchant WHERE id = $1 AND "workspaceId" = $2',
      [c.req.param('id'), gated.access.workspaceId],
    );
    if (!merchant.rows[0]) {
      return jsonError('not_found', 'Merchant not found', 404);
    }
    const id = crypto.randomUUID();
    await gated.database.query(
      `INSERT INTO "merchant_alias" (id, "userId", "workspaceId", "merchantId", "matchText")
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        gated.session.user.id,
        gated.access.workspaceId,
        c.req.param('id'),
        parsed.data.matchText,
      ],
    );
    await audit(
      gated.database,
      gated.session.user.id,
      'merchant.alias',
      'merchant_alias',
      id,
      gated.access.workspaceId,
    );
    return c.json({
      id,
      merchantId: c.req.param('id'),
      matchText: parsed.data.matchText,
    });
  });

  app.get('/api/intelligence/rules', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    return c.json({
      rules: await loadOwnerRules(
        gated.database,
        gated.session.user.id,
        gated.access.workspaceId,
      ),
    });
  });

  app.post('/api/intelligence/rules', async (c) => {
    const gated = await gate(c, true);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = ruleCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_rule', 'Rule is invalid', 400);
    }
    if (
      !parsed.data.payeeEquals &&
      !parsed.data.payeeContains &&
      !parsed.data.descriptionEquals &&
      !parsed.data.descriptionContains &&
      !parsed.data.accountId &&
      parsed.data.minMinor === undefined &&
      parsed.data.maxMinor === undefined &&
      !parsed.data.uncategorised
    ) {
      return jsonError('invalid_rule', 'Rule is invalid', 400);
    }
    if (
      !parsed.data.merchantId &&
      !parsed.data.categoryId &&
      !parsed.data.tagId
    ) {
      return jsonError('invalid_rule', 'Rule is invalid', 400);
    }
    const userId = gated.session.user.id;
    if (parsed.data.merchantId) {
      const merchant = await gated.database.query(
        'SELECT id FROM merchant WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.merchantId, gated.access.workspaceId],
      );
      if (!merchant.rows[0]) {
        return jsonError('invalid_rule', 'Rule is invalid', 400);
      }
    }
    if (parsed.data.categoryId) {
      const category = await gated.database.query(
        'SELECT id FROM category WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.categoryId, gated.access.workspaceId],
      );
      if (!category.rows[0]) {
        return jsonError('invalid_rule', 'Rule is invalid', 400);
      }
    }
    if (parsed.data.tagId) {
      const tag = await gated.database.query(
        'SELECT id FROM tag WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.tagId, gated.access.workspaceId],
      );
      if (!tag.rows[0]) {
        return jsonError('invalid_rule', 'Rule is invalid', 400);
      }
    }
    if (parsed.data.accountId) {
      const account = await gated.database.query(
        'SELECT id FROM "financial_account" WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.accountId, gated.access.workspaceId],
      );
      if (!account.rows[0]) {
        return jsonError('invalid_rule', 'Rule is invalid', 400);
      }
    }
    const id = crypto.randomUUID();
    await gated.database.query(
      `INSERT INTO "categorisation_rule" (id, "userId", "workspaceId", priority, enabled)
       VALUES ($1, $2, $3, $4, true)`,
      [id, userId, gated.access.workspaceId, parsed.data.priority],
    );
    const conditions: Array<{
      kind: string;
      matchText: string;
      accountId: string | null;
      minMinor: number | null;
      maxMinor: number | null;
    }> = [];
    if (parsed.data.payeeEquals) {
      conditions.push({
        kind: 'payee_equals',
        matchText: parsed.data.payeeEquals,
        accountId: null,
        minMinor: null,
        maxMinor: null,
      });
    }
    if (parsed.data.payeeContains) {
      conditions.push({
        kind: 'payee_contains',
        matchText: parsed.data.payeeContains,
        accountId: null,
        minMinor: null,
        maxMinor: null,
      });
    }
    if (parsed.data.descriptionEquals) {
      conditions.push({
        kind: 'description_equals',
        matchText: parsed.data.descriptionEquals,
        accountId: null,
        minMinor: null,
        maxMinor: null,
      });
    }
    if (parsed.data.descriptionContains) {
      conditions.push({
        kind: 'description_contains',
        matchText: parsed.data.descriptionContains,
        accountId: null,
        minMinor: null,
        maxMinor: null,
      });
    }
    if (parsed.data.accountId) {
      conditions.push({
        kind: 'account',
        matchText: '',
        accountId: parsed.data.accountId,
        minMinor: null,
        maxMinor: null,
      });
    }
    if (
      parsed.data.minMinor !== undefined ||
      parsed.data.maxMinor !== undefined
    ) {
      conditions.push({
        kind: 'amount_range',
        matchText: '',
        accountId: null,
        minMinor: parsed.data.minMinor ?? null,
        maxMinor: parsed.data.maxMinor ?? null,
      });
    }
    if (parsed.data.uncategorised) {
      conditions.push({
        kind: 'uncategorised',
        matchText: '',
        accountId: null,
        minMinor: null,
        maxMinor: null,
      });
    }
    for (const condition of conditions) {
      await gated.database.query(
        `INSERT INTO "categorisation_rule_condition"
          (id, "userId", "workspaceId", "ruleId", kind, "matchText", "accountId", "minMinor", "maxMinor")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          crypto.randomUUID(),
          userId,
          gated.access.workspaceId,
          id,
          condition.kind,
          condition.matchText,
          condition.accountId,
          condition.minMinor,
          condition.maxMinor,
        ],
      );
    }
    if (parsed.data.merchantId) {
      await gated.database.query(
        `INSERT INTO "categorisation_rule_action"
          (id, "userId", "workspaceId", "ruleId", kind, "merchantId") VALUES ($1, $2, $3, $4, 'set_merchant', $5)`,
        [
          crypto.randomUUID(),
          userId,
          gated.access.workspaceId,
          id,
          parsed.data.merchantId,
        ],
      );
    }
    if (parsed.data.categoryId) {
      await gated.database.query(
        `INSERT INTO "categorisation_rule_action"
          (id, "userId", "workspaceId", "ruleId", kind, "categoryId") VALUES ($1, $2, $3, $4, 'set_category', $5)`,
        [
          crypto.randomUUID(),
          userId,
          gated.access.workspaceId,
          id,
          parsed.data.categoryId,
        ],
      );
    }
    if (parsed.data.tagId) {
      await gated.database.query(
        `INSERT INTO "categorisation_rule_action"
          (id, "userId", "workspaceId", "ruleId", kind, "tagId") VALUES ($1, $2, $3, $4, 'add_tag', $5)`,
        [
          crypto.randomUUID(),
          userId,
          gated.access.workspaceId,
          id,
          parsed.data.tagId,
        ],
      );
    }
    await audit(
      gated.database,
      gated.session.user.id,
      'rule.create',
      'categorisation_rule',
      id,
      gated.access.workspaceId,
    );
    return c.json({ id });
  });

  app.get('/api/intelligence/suggestions', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const userId = gated.session.user.id;
    const rules = await loadOwnerRules(
      gated.database,
      userId,
      gated.access.workspaceId,
    );
    const aliases = await gated.database.query<{
      merchantId: string;
      matchText: string;
    }>(
      'SELECT "merchantId", "matchText" FROM "merchant_alias" WHERE "workspaceId" = $1',
      [gated.access.workspaceId],
    );
    const links = await gated.database.query<{ transactionId: string }>(
      'SELECT "transactionId" FROM "transaction_merchant" WHERE "workspaceId" = $1',
      [gated.access.workspaceId],
    );
    const linked = new Set(links.rows.map((row) => row.transactionId));
    const suggestions = [];
    for (const row of await loadPostedRows(
      gated.database,
      gated.access.workspaceId,
    )) {
      const suggestion = suggestFromRules(rules, {
        payee: row.payee,
        rawDescription: row.rawDescription,
        amountMinor: row.amountMinor,
        accountId: row.accountId,
        categoryId: row.categoryId,
        reversed: row.reversed,
        kind: row.kind,
      });
      const aliasMerchantId = matchMerchantAlias(
        aliases.rows,
        row.payee,
        row.rawDescription,
      );
      const merchantId = suggestion?.merchantId ?? aliasMerchantId;
      const suggestedMerchantId = linked.has(row.id) ? null : merchantId;
      const suggestedCategoryId =
        suggestion?.categoryId && suggestion.categoryId !== row.categoryId
          ? suggestion.categoryId
          : null;
      const suggestedTagId = suggestion?.tagId ?? null;
      if (!suggestedMerchantId && !suggestedCategoryId && !suggestedTagId) {
        continue;
      }
      suggestions.push({
        transactionId: row.id,
        payee: row.payee,
        rawDescription: row.rawDescription,
        categoryId: row.categoryId,
        suggestedMerchantId,
        suggestedCategoryId,
        suggestedTagId,
      });
    }
    return c.json({ suggestions });
  });

  app.post('/api/intelligence/transactions/:id/merchant', async (c) => {
    const gated = await gate(c, true);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = acceptMerchantSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_merchant', 'Merchant is invalid', 400);
    }
    const userId = gated.session.user.id;
    const transaction = await gated.database.query<{
      id: string;
      rawDescription: string;
    }>(
      'SELECT id, "rawDescription" FROM "ledger_transaction" WHERE id = $1 AND "workspaceId" = $2',
      [c.req.param('id'), gated.access.workspaceId],
    );
    const merchant = await gated.database.query(
      'SELECT id FROM merchant WHERE id = $1 AND "workspaceId" = $2',
      [parsed.data.merchantId, gated.access.workspaceId],
    );
    if (!transaction.rows[0] || !merchant.rows[0]) {
      return jsonError('not_found', 'Merchant link is invalid', 404);
    }
    await gated.database.query(
      `INSERT INTO "transaction_merchant" (id, "userId", "workspaceId", "transactionId", "merchantId")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("transactionId") DO UPDATE SET "merchantId" = EXCLUDED."merchantId"`,
      [
        crypto.randomUUID(),
        userId,
        gated.access.workspaceId,
        transaction.rows[0].id,
        parsed.data.merchantId,
      ],
    );
    await audit(
      gated.database,
      gated.session.user.id,
      'merchant.link',
      'ledger_transaction',
      transaction.rows[0].id,
      gated.access.workspaceId,
    );
    return c.json({
      transactionId: transaction.rows[0].id,
      merchantId: parsed.data.merchantId,
      rawDescription: transaction.rows[0].rawDescription,
    });
  });

  app.post('/api/intelligence/transactions/:id/category', async (c) => {
    const gated = await gate(c, true);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = acceptCategorySchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_category', 'Category is invalid', 400);
    }
    const userId = gated.session.user.id;
    await ensureSystemAccounts(
      gated.database,
      userId,
      gated.access.workspaceId,
    );
    const transaction = await gated.database.query<{
      id: string;
      journalId: string;
      categoryId: string | null;
      originalAmountMinor: string | number;
      originalCurrency: string;
      reversed: boolean;
      source: string;
      transferId: string | null;
      date: string;
    }>(
      `SELECT t.id, t."journalId", t."categoryId", t."originalAmountMinor",
              t."originalCurrency", t.reversed, j.source, t."transferId", j.date::text AS date
       FROM "ledger_transaction" t
       INNER JOIN "journal_entry" j ON j.id = t."journalId"
       WHERE t.id = $1 AND t."workspaceId" = $2`,
      [c.req.param('id'), gated.access.workspaceId],
    );
    const row = transaction.rows[0];
    if (!row) {
      return jsonError('not_found', 'Transaction not found', 404);
    }
    const kind = kindFromSource(row.source, row.transferId);
    if (!canReclassifyCategory({ kind, reversed: row.reversed })) {
      return jsonError('invalid_category', 'Category cannot be changed', 400);
    }
    const splits = await gated.database.query<{ id: string }>(
      'SELECT id FROM "ledger_transaction_split" WHERE "transactionId" = $1',
      [row.id],
    );
    if (splits.rows.length > 0 && !parsed.data.splitId) {
      return jsonError('invalid_category', 'Category cannot be changed', 400);
    }
    const categoryKind = kind === 'income' ? 'income' : 'expense';
    const toAccount = await categoryAccountId(
      gated.database,
      gated.access.workspaceId,
      parsed.data.categoryId,
      categoryKind,
    );
    if (!toAccount) {
      return jsonError('invalid_category', 'Category is invalid', 400);
    }
    let amountMinor = asSafeInteger(row.originalAmountMinor);
    let fromCategoryId = row.categoryId;
    if (parsed.data.splitId) {
      const split = await gated.database.query<{
        id: string;
        categoryId: string;
        amountMinor: string | number;
      }>(
        `SELECT id, "categoryId", "amountMinor" FROM "ledger_transaction_split"
         WHERE id = $1 AND "transactionId" = $2`,
        [parsed.data.splitId, row.id],
      );
      if (!split.rows[0]) {
        return jsonError('invalid_category', 'Split is invalid', 400);
      }
      fromCategoryId = split.rows[0].categoryId;
      amountMinor = asSafeInteger(split.rows[0].amountMinor);
    }
    const fromAccount = await categoryAccountId(
      gated.database,
      gated.access.workspaceId,
      fromCategoryId,
      categoryKind,
    );
    if (!fromAccount) {
      return jsonError('invalid_category', 'Category is invalid', 400);
    }
    let journal;
    try {
      journal = buildReclassificationJournal({
        date: row.date.slice(0, 10),
        memo: 'Reclassification',
        kind:
          kind === 'refund'
            ? 'refund'
            : kind === 'income'
              ? 'income'
              : 'expense',
        fromCategoryAccountId: fromAccount,
        toCategoryAccountId: toAccount,
        amountMinor,
        currency: row.originalCurrency,
      });
    } catch {
      return jsonError('invalid_category', 'Category is invalid', 400);
    }
    const client = await gated.database.connect();
    try {
      await client.query('BEGIN');
      const posted = await persistPostedJournal(client, {
        userId,
        workspaceId: gated.access.workspaceId,
        journal,
        source: 'reclassification',
        transactions: [],
      });
      if (parsed.data.splitId) {
        await client.query(
          'UPDATE "ledger_transaction_split" SET "categoryId" = $1 WHERE id = $2',
          [parsed.data.categoryId, parsed.data.splitId],
        );
      } else {
        await client.query(
          'UPDATE "ledger_transaction" SET "categoryId" = $1 WHERE id = $2 AND "workspaceId" = $3',
          [parsed.data.categoryId, row.id, gated.access.workspaceId],
        );
      }
      const correctionId = crypto.randomUUID();
      await client.query(
        `INSERT INTO "category_correction"
          (id, "userId", "workspaceId", "transactionId", "fromCategoryId", "toCategoryId", "journalId")
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          correctionId,
          userId,
          gated.access.workspaceId,
          row.id,
          fromCategoryId,
          parsed.data.categoryId,
          posted.journalId,
        ],
      );
      await client.query('COMMIT');
      await audit(
        gated.database,
        userId,
        'category.reclassify',
        'ledger_transaction',
        row.id,
      );
      return c.json({
        transactionId: row.id,
        categoryId: parsed.data.categoryId,
        journalId: posted.journalId,
      });
    } catch {
      await client.query('ROLLBACK');
      return jsonError(
        'invalid_category',
        'Category could not be changed',
        400,
      );
    } finally {
      client.release();
    }
  });

  app.post('/api/import/lines/:id/keep-suggestion', async (c) => {
    const gated = await gate(c, true);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = keepSuggestionSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_import', 'Suggestion is invalid', 400);
    }
    if (parsed.data.categoryId) {
      const category = await gated.database.query(
        'SELECT id FROM category WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.categoryId, gated.access.workspaceId],
      );
      if (!category.rows[0]) {
        return jsonError('invalid_import', 'Suggestion is invalid', 400);
      }
    }
    if (parsed.data.merchantId) {
      const merchant = await gated.database.query(
        'SELECT id FROM merchant WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.merchantId, gated.access.workspaceId],
      );
      if (!merchant.rows[0]) {
        return jsonError('invalid_import', 'Suggestion is invalid', 400);
      }
    }
    const updated = await gated.database.query(
      `UPDATE "import_line"
       SET "categoryId" = COALESCE($1, "categoryId"),
           "merchantId" = COALESCE($2, "merchantId")
       WHERE id = $3 AND "workspaceId" = $4
         AND "batchId" IN (SELECT id FROM "import_batch" WHERE status = 'preview' AND "workspaceId" = $4)`,
      [
        parsed.data.categoryId ?? null,
        parsed.data.merchantId ?? null,
        c.req.param('id'),
        gated.access.workspaceId,
      ],
    );
    if (updated.rowCount !== 1) {
      return jsonError('invalid_import', 'Suggestion is invalid', 400);
    }
    return c.json({
      id: c.req.param('id'),
      categoryId: parsed.data.categoryId ?? null,
      merchantId: parsed.data.merchantId ?? null,
    });
  });

  app.get('/api/intelligence/health-score', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const payload = await buildHealthScore(
      gated.database,
      gated.session.user.id,
      gated.access.workspaceId,
    );
    return c.json(payload);
  });

  app.get('/api/intelligence/insights', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    return c.json({
      insights: await buildInsights(
        gated.database,
        gated.session.user.id,
        gated.access.workspaceId,
      ),
    });
  });

  app.post('/api/intelligence/assistant', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const parsed = assistantSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_query', 'Query is invalid', 400);
    }
    const query = parseAssistantQuery(parsed.data.query);
    if (!query) {
      return c.json({
        status: 'unavailable',
        label: 'calculated',
        generative: 'unavailable',
      });
    }
    const figures = await assistantFigures(
      gated.database,
      gated.session.user.id,
      query.kind === 'category_spend' ? query.categoryName : null,
      gated.access.workspaceId,
    );
    return c.json({
      ...answerAssistantQuery(query, figures),
      generative: 'unavailable',
    });
  });
}

async function postedMonthTotals(
  database: Pool,
  workspaceId: string,
  startOn: string,
  endOn: string,
) {
  let incomeMinor = 0;
  let expenseMinor = 0;
  for (const row of await loadPostedRows(database, workspaceId)) {
    if (row.reversed || row.date < startOn || row.date > endOn) {
      continue;
    }
    if (row.kind === 'income') {
      incomeMinor += row.amountMinor;
    }
    if (row.kind === 'expense') {
      expenseMinor += row.amountMinor;
    }
    if (row.kind === 'refund') {
      expenseMinor -= row.amountMinor;
    }
  }
  return { incomeMinor, expenseMinor };
}

async function cashAndBankMinor(
  database: Pool,
  workspaceId: string,
): Promise<number> {
  const accounts = await database.query<{
    kind: string;
    balanceMinor: string | number;
  }>(
    `SELECT fa.kind,
            COALESCE(SUM(
              CASE
                WHEN posted.id IS NULL THEN 0
                WHEN posted.direction = 'debit' THEN posted."amountMinor"
                ELSE -posted."amountMinor"
              END
            ), 0) AS "balanceMinor"
     FROM "financial_account" fa
     LEFT JOIN "posting" posted
       ON posted."ledgerAccountId" = fa."ledgerAccountId"
      AND EXISTS (
        SELECT 1 FROM "journal_entry" journal
        WHERE journal.id = posted."journalId"
          AND journal.status = 'posted'
          AND journal."workspaceId" = fa."workspaceId"
      )
     WHERE fa."workspaceId" = $1 AND fa.kind IN ('cash', 'bank')
     GROUP BY fa.id, fa.kind`,
    [workspaceId],
  );
  return accounts.rows.reduce(
    (sum, row) => sum + asSafeInteger(row.balanceMinor),
    0,
  );
}

async function buildHealthScore(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const prefs = await ownerPrefs(database, userId);
  const currentStart = monthStart(prefs.todayOn);
  const current = await postedMonthTotals(
    database,
    workspaceId,
    currentStart,
    prefs.todayOn,
  );
  const completeMonths: Array<{ incomeMinor: number; expenseMinor: number }> =
    [];
  for (let offset = 3; offset >= 1; offset -= 1) {
    const start = addMonths(currentStart, -offset);
    completeMonths.push(
      await postedMonthTotals(database, workspaceId, start, monthEnd(start)),
    );
  }
  const books = await loadPostedRows(database, workspaceId);
  const earliest = books.find((row) => !row.reversed)?.date;
  const completeMonthCount =
    earliest && earliest <= addMonths(currentStart, -3) ? 3 : 0;
  const averageExpense =
    completeMonthCount === 3
      ? Math.trunc(
          completeMonths.reduce((sum, month) => sum + month.expenseMinor, 0) /
            3,
        )
      : 0;
  const loans = await database.query<{ paymentMinor: string | number }>(
    `SELECT "paymentMinor" FROM loan WHERE "workspaceId" = $1 AND archived = false`,
    [workspaceId],
  );
  const monthlyDebt = loans.rows.reduce(
    (sum, row) => sum + asSafeInteger(row.paymentMinor),
    0,
  );
  const budget = await loadOwnerBudgetSignals(database, userId, workspaceId);
  const factors = [
    savingsRateFactor(current.incomeMinor, current.expenseMinor),
    emergencyFundFactor(
      await cashAndBankMinor(database, workspaceId),
      averageExpense,
      completeMonthCount,
    ),
    debtToIncomeFactor(monthlyDebt, current.incomeMinor),
    budgetAdherenceFactor(
      budget.envelopes.map((envelope) => envelope.remainingMinor),
      budget.periodOpen,
    ),
    cashFlowStabilityFactor(
      completeMonthCount === 3
        ? completeMonths.map((month) => month.incomeMinor - month.expenseMinor)
        : [],
    ),
  ];
  const score = healthScore(factors);
  const snapshotId = crypto.randomUUID();
  await database.query(
    `INSERT INTO "health_score_snapshot" (id, "userId", "workspaceId", "scoredOn", "scoreBps", explanation)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      snapshotId,
      userId,
      workspaceId,
      prefs.todayOn,
      score.scoreBasisPoints,
      JSON.stringify(score.factors),
    ],
  );
  await audit(
    database,
    userId,
    'health_score.snapshot',
    'health_score_snapshot',
    snapshotId,
    workspaceId,
  );
  return {
    status: score.status,
    scoreBasisPoints: score.scoreBasisPoints,
    factors: score.factors,
    label: 'explained',
  };
}

async function buildInsights(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const prefs = await ownerPrefs(database, userId);
  const current = await postedMonthTotals(
    database,
    workspaceId,
    monthStart(prefs.todayOn),
    prefs.todayOn,
  );
  let uncategorisedSpentMinor = 0;
  const uncategorisedRecordIds: string[] = [];
  for (const row of await loadPostedRows(database, workspaceId)) {
    if (
      !row.reversed &&
      row.kind === 'expense' &&
      row.categoryId === null &&
      row.date >= monthStart(prefs.todayOn)
    ) {
      uncategorisedSpentMinor += row.amountMinor;
      uncategorisedRecordIds.push(row.id);
    }
  }
  void current;
  const budget = await loadOwnerBudgetSignals(database, userId, workspaceId);
  const dueUntil = new Date(`${prefs.todayOn}T00:00:00Z`);
  dueUntil.setUTCDate(dueUntil.getUTCDate() + 7);
  const bills = await database.query<{
    id: string;
    name: string;
    dueOn: Date | string;
  }>(
    `SELECT o.id, b.name, o."dueOn"
     FROM "bill_occurrence" o
     INNER JOIN "recurring_bill" b ON b.id = o."billId"
     WHERE o."workspaceId" = $1 AND o.status = 'unpaid'
       AND o."dueOn" >= $2 AND o."dueOn" <= $3`,
    [workspaceId, prefs.todayOn, dueUntil.toISOString().slice(0, 10)],
  );
  return deriveInsights({
    uncategorisedSpentMinor,
    uncategorisedRecordIds,
    currency: prefs.currency,
    negativeEnvelopes: budget.envelopes
      .filter((envelope) => envelope.remainingMinor < 0)
      .map((envelope) => ({ id: envelope.id, name: envelope.name })),
    watchlistBreaches: budget.watchlistBreaches,
    billsDue: bills.rows.map((row) => ({
      id: row.id,
      name: row.name,
      dueOn: asDateOnly(row.dueOn),
    })),
  });
}

async function assistantFigures(
  database: Pool,
  userId: string,
  categoryName: string | null,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const prefs = await ownerPrefs(database, userId);
  const safe = await loadOwnerSafeToSpend(database, userId, workspaceId);
  let categorySpendMinor: number | null = null;
  if (categoryName) {
    const category = await database.query<{ id: string }>(
      'SELECT id FROM category WHERE "workspaceId" = $1 AND lower(name) = lower($2)',
      [workspaceId, categoryName],
    );
    if (category.rows[0]) {
      categorySpendMinor = 0;
      for (const row of await loadPostedRows(database, workspaceId)) {
        if (
          !row.reversed &&
          row.kind === 'expense' &&
          row.categoryId === category.rows[0].id &&
          row.date >= monthStart(prefs.todayOn)
        ) {
          categorySpendMinor += row.amountMinor;
        }
      }
    }
  }
  const unpaid = await database.query<{ total: string | number }>(
    `SELECT COALESCE(SUM("expectedAmountMinor"), 0) AS total
     FROM "bill_occurrence" WHERE "workspaceId" = $1 AND status = 'unpaid'`,
    [workspaceId],
  );
  return {
    safeToSpendMinor: safe.safeToSpendMinor,
    currency: prefs.currency,
    categorySpendMinor,
    unpaidBillsMinor: asSafeInteger(unpaid.rows[0]?.total ?? 0),
    cashAndBankMinor: await cashAndBankMinor(database, workspaceId),
  };
}
