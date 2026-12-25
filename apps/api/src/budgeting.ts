import {
  assertNonOverlappingPeriods,
  assertPeriodBounds,
  convertBudgetAmount,
  envelopeAvailable,
  isCurrencyCode,
  postedIncomeMinor,
  rolloverMinor,
  safeToSpend,
  spentForCategory,
  uncategorisedSpentMinor,
  matchesWatchlist,
  watchlistBreached,
  watchlistPeriodTotal,
  type BudgetActivityKind,
  type BudgetActivityLine,
  type BudgetFxSnapshot,
  type BudgetPeriodBounds,
  type WatchlistActivityLine,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

type PeriodRow = {
  id: string;
  startOn: Date | string;
  endOn: Date | string;
  currency: string;
  status: 'open' | 'closed';
};

type EnvelopeRow = {
  id: string;
  name: string;
  categoryId: string | null;
  rolloverMode: 'none' | 'positive' | 'positive_and_negative';
  archived: boolean;
};

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const periodCreateSchema = z.object({
  startOn: dateSchema,
  endOn: dateSchema,
  currency: z.string().optional(),
});

const envelopeCreateSchema = z.object({
  name: z.string().trim().min(1),
  categoryId: z.string().min(1).optional(),
  rolloverMode: z
    .enum(['none', 'positive', 'positive_and_negative'])
    .optional(),
});

const allocationSchema = z.object({
  periodId: z.string().min(1),
  envelopeId: z.string().min(1),
  allocatedMinor: z.number().int().nonnegative(),
});

const transferSchema = z.object({
  periodId: z.string().min(1),
  fromEnvelopeId: z.string().min(1),
  toEnvelopeId: z.string().min(1),
  amountMinor: z.number().int().positive(),
});

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

function asDateOnly(value: Date | string): string {
  if (typeof value === 'string') {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

function serializePeriod(row: PeriodRow) {
  return {
    id: row.id,
    startOn: asDateOnly(row.startOn),
    endOn: asDateOnly(row.endOn),
    currency: row.currency,
    status: row.status,
  };
}

function serializeEnvelope(row: EnvelopeRow) {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.categoryId,
    rolloverMode: row.rolloverMode,
    archived: row.archived,
  };
}

async function ownerCurrency(database: Pool, userId: string): Promise<string> {
  const preference = await database.query<{ primaryCurrency: string }>(
    'SELECT "primaryCurrency" FROM "user" WHERE id = $1',
    [userId],
  );
  return preference.rows[0]?.primaryCurrency ?? 'LKR';
}

export function registerBudgetRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, requireEnrolledSession } = options;

  async function scoped(headers: Headers, userId: string, write = false) {
    return requireWorkspaceAccess(
      database,
      headers,
      userId,
      jsonError('not_found', 'Budget is unavailable', 404),
      write,
    );
  }

  app.get('/api/budget/periods', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget periods are unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<PeriodRow>(
      'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE "workspaceId" = $1 ORDER BY "startOn"',
      [access.access.workspaceId],
    );
    return c.json({ periods: rows.rows.map(serializePeriod) });
  });

  app.post('/api/budget/periods', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget periods are unavailable', 404);
    }
    const parsed = periodCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Budget period is invalid', 400);
    }
    try {
      assertPeriodBounds(parsed.data.startOn, parsed.data.endOn);
    } catch {
      return jsonError('invalid_request', 'Budget period is invalid', 400);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const currency =
      parsed.data.currency ?? (await ownerCurrency(database, userId));
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid_request', 'Budget currency is invalid', 400);
    }

    const existing = await database.query<PeriodRow>(
      'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE "workspaceId" = $1',
      [workspaceId],
    );
    const bounds: BudgetPeriodBounds[] = existing.rows.map((row) => ({
      startOn: asDateOnly(row.startOn),
      endOn: asDateOnly(row.endOn),
    }));
    try {
      assertNonOverlappingPeriods(bounds, {
        startOn: parsed.data.startOn,
        endOn: parsed.data.endOn,
      });
    } catch {
      return jsonError('conflict', 'Budget periods must not overlap', 409);
    }

    const id = crypto.randomUUID();
    await database.query(
      `INSERT INTO "budget_period" (id, "userId", "workspaceId", "startOn", "endOn", currency, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'open')`,
      [
        id,
        userId,
        workspaceId,
        parsed.data.startOn,
        parsed.data.endOn,
        currency,
      ],
    );
    await seedRolloverFromPreviousPeriod(
      database,
      userId,
      workspaceId,
      id,
      currency,
      {
        startOn: parsed.data.startOn,
        endOn: parsed.data.endOn,
      },
    );
    return c.json({
      id,
      startOn: parsed.data.startOn,
      endOn: parsed.data.endOn,
      currency,
      status: 'open',
    });
  });

  app.get('/api/budget/envelopes', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget envelopes are unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<EnvelopeRow>(
      `SELECT id, name, "categoryId", "rolloverMode", archived
       FROM "envelope" WHERE "workspaceId" = $1 AND archived = false ORDER BY name`,
      [access.access.workspaceId],
    );
    return c.json({ envelopes: rows.rows.map(serializeEnvelope) });
  });

  app.post('/api/budget/envelopes', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget envelopes are unavailable', 404);
    }
    const parsed = envelopeCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Budget envelope is invalid', 400);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    if (parsed.data.categoryId) {
      const category = await database.query<{ id: string; kind: string }>(
        'SELECT id, kind FROM "category" WHERE id = $1 AND "workspaceId" = $2',
        [parsed.data.categoryId, workspaceId],
      );
      if (!category.rows[0] || category.rows[0].kind !== 'expense') {
        return jsonError(
          'invalid_request',
          'Envelope category is invalid',
          400,
        );
      }
    }

    const id = crypto.randomUUID();
    const rolloverMode = parsed.data.rolloverMode ?? 'none';
    await database.query(
      `INSERT INTO "envelope" (id, "userId", "workspaceId", name, "categoryId", "rolloverMode")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        userId,
        workspaceId,
        parsed.data.name,
        parsed.data.categoryId ?? null,
        rolloverMode,
      ],
    );
    return c.json({
      id,
      name: parsed.data.name,
      categoryId: parsed.data.categoryId ?? null,
      rolloverMode,
      archived: false,
    });
  });

  app.post('/api/budget/allocations', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget allocations are unavailable', 404);
    }
    const parsed = allocationSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Budget allocation is invalid', 400);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const period = await database.query<PeriodRow>(
      'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE id = $1 AND "workspaceId" = $2',
      [parsed.data.periodId, workspaceId],
    );
    const envelope = await database.query<EnvelopeRow>(
      'SELECT id, name, "categoryId", "rolloverMode", archived FROM "envelope" WHERE id = $1 AND "workspaceId" = $2',
      [parsed.data.envelopeId, workspaceId],
    );
    if (
      !period.rows[0] ||
      !envelope.rows[0] ||
      period.rows[0].status !== 'open'
    ) {
      return jsonError(
        'not_found',
        'Budget allocation target was not found',
        404,
      );
    }

    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM "budget_allocation" WHERE "periodId" = $1 AND "envelopeId" = $2 AND "workspaceId" = $3',
        [parsed.data.periodId, parsed.data.envelopeId, workspaceId],
      );
      if (existing.rows[0]) {
        await client.query(
          'UPDATE "budget_allocation" SET "allocatedMinor" = $1 WHERE id = $2',
          [parsed.data.allocatedMinor, existing.rows[0].id],
        );
      } else {
        await client.query(
          `INSERT INTO "budget_allocation"
            (id, "userId", "workspaceId", "periodId", "envelopeId", "allocatedMinor", "rolloverMinor", currency)
           VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`,
          [
            crypto.randomUUID(),
            userId,
            workspaceId,
            parsed.data.periodId,
            parsed.data.envelopeId,
            parsed.data.allocatedMinor,
            period.rows[0].currency,
          ],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    await writeBudgetAudit(database, {
      userId,
      workspaceId,
      action: 'budget.allocate',
      entityType: 'budget_allocation',
      entityId: parsed.data.envelopeId,
    });

    return c.json({
      periodId: parsed.data.periodId,
      envelopeId: parsed.data.envelopeId,
      allocatedMinor: parsed.data.allocatedMinor,
      currency: period.rows[0].currency,
    });
  });

  app.post('/api/budget/transfers', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget transfers are unavailable', 404);
    }
    const parsed = transferSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Budget transfer is invalid', 400);
    }
    if (parsed.data.fromEnvelopeId === parsed.data.toEnvelopeId) {
      return jsonError('invalid_request', 'Budget transfer is invalid', 400);
    }

    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const period = await database.query<PeriodRow>(
      'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE id = $1 AND "workspaceId" = $2',
      [parsed.data.periodId, workspaceId],
    );
    const envelopes = await database.query<{ id: string }>(
      'SELECT id FROM "envelope" WHERE "workspaceId" = $1 AND id = ANY($2::text[])',
      [workspaceId, [parsed.data.fromEnvelopeId, parsed.data.toEnvelopeId]],
    );
    if (
      !period.rows[0] ||
      period.rows[0].status !== 'open' ||
      envelopes.rows.length !== 2
    ) {
      return jsonError(
        'not_found',
        'Budget transfer target was not found',
        404,
      );
    }

    const id = crypto.randomUUID();
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO "envelope_transfer"
          (id, "userId", "workspaceId", "periodId", "fromEnvelopeId", "toEnvelopeId", "amountMinor", currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          userId,
          workspaceId,
          parsed.data.periodId,
          parsed.data.fromEnvelopeId,
          parsed.data.toEnvelopeId,
          parsed.data.amountMinor,
          period.rows[0].currency,
        ],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    await writeBudgetAudit(database, {
      userId,
      workspaceId,
      action: 'budget.transfer',
      entityType: 'envelope_transfer',
      entityId: id,
    });

    return c.json({
      id,
      periodId: parsed.data.periodId,
      fromEnvelopeId: parsed.data.fromEnvelopeId,
      toEnvelopeId: parsed.data.toEnvelopeId,
      amountMinor: parsed.data.amountMinor,
      currency: period.rows[0].currency,
    });
  });

  app.get('/api/budget/periods/:id', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget summary is unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const period = await database.query<PeriodRow>(
      'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE id = $1 AND "workspaceId" = $2',
      [c.req.param('id'), workspaceId],
    );
    if (!period.rows[0]) {
      return jsonError('not_found', 'Budget period was not found', 404);
    }
    const bounds = {
      startOn: asDateOnly(period.rows[0].startOn),
      endOn: asDateOnly(period.rows[0].endOn),
    };
    const budgetCurrency = period.rows[0].currency;
    const activity = await loadConvertedActivity(
      database,
      workspaceId,
      budgetCurrency,
    );
    const envelopes = await database.query<EnvelopeRow>(
      `SELECT id, name, "categoryId", "rolloverMode", archived
       FROM "envelope" WHERE "workspaceId" = $1 AND archived = false ORDER BY name`,
      [workspaceId],
    );
    const allocations = await database.query<{
      envelopeId: string;
      allocatedMinor: string | number;
      rolloverMinor: string | number;
    }>(
      `SELECT "envelopeId", "allocatedMinor", "rolloverMinor"
       FROM "budget_allocation" WHERE "workspaceId" = $1 AND "periodId" = $2`,
      [workspaceId, period.rows[0].id],
    );
    const transfers = await database.query<{
      fromEnvelopeId: string;
      toEnvelopeId: string;
      amountMinor: string | number;
    }>(
      `SELECT "fromEnvelopeId", "toEnvelopeId", "amountMinor"
       FROM "envelope_transfer" WHERE "workspaceId" = $1 AND "periodId" = $2`,
      [workspaceId, period.rows[0].id],
    );

    const convertedLines = activity.lines;
    const envelopeSummaries = envelopes.rows.map((envelope) => {
      const allocation = allocations.rows.find(
        (row) => row.envelopeId === envelope.id,
      );
      const allocatedMinor = allocation
        ? asSafeInteger(allocation.allocatedMinor)
        : 0;
      const rolloverMinor = allocation
        ? asSafeInteger(allocation.rolloverMinor)
        : 0;
      const transferNet = transfers.rows.reduce((sum, transfer) => {
        const amount = asSafeInteger(transfer.amountMinor);
        if (transfer.toEnvelopeId === envelope.id) {
          return sum + amount;
        }
        if (transfer.fromEnvelopeId === envelope.id) {
          return sum - amount;
        }
        return sum;
      }, 0);
      const spentMinor = envelope.categoryId
        ? spentForCategory(convertedLines, envelope.categoryId, bounds)
        : 0;
      const availableMinor = envelopeAvailable({
        allocatedMinor: allocatedMinor + transferNet,
        rolloverMinor,
        spentMinor,
      });
      return {
        id: envelope.id,
        name: envelope.name,
        categoryId: envelope.categoryId,
        rolloverMode: envelope.rolloverMode,
        allocatedMinor,
        rolloverMinor,
        spentMinor,
        availableMinor,
      };
    });

    const postedIncome = postedIncomeMinor(convertedLines, bounds);
    const allocatedTotal = envelopeSummaries.reduce(
      (sum, envelope) => sum + envelope.allocatedMinor,
      0,
    );
    const rolloverTotal = envelopeSummaries.reduce(
      (sum, envelope) => sum + envelope.rolloverMinor,
      0,
    );
    const uncategorised = uncategorisedSpentMinor(convertedLines, bounds);
    const spentTotal =
      envelopeSummaries.reduce(
        (sum, envelope) => sum + envelope.spentMinor,
        0,
      ) + uncategorised;

    return c.json({
      period: serializePeriod(period.rows[0]),
      postedIncomeMinor: postedIncome,
      allocatedMinor: allocatedTotal,
      availableToAllocateMinor: postedIncome - allocatedTotal,
      uncategorisedSpentMinor: uncategorised,
      envelopes: envelopeSummaries,
      safeToSpend: safeToSpend({
        postedIncomeMinor: postedIncome,
        allocatedMinor: allocatedTotal,
        rolloverMinor: rolloverTotal,
        spentMinor: spentTotal,
        envelopeAvailableMinor: envelopeSummaries.map(
          (envelope) => envelope.availableMinor,
        ),
      }),
      unconverted: activity.unconverted,
      watchlists: await loadWatchlistSummaries(
        database,
        workspaceId,
        period.rows[0],
      ),
      alerts: await loadBudgetAlerts(
        database,
        workspaceId,
        period.rows[0],
        envelopeSummaries,
      ),
    });
  });

  app.post('/api/budget/periods/:id/close', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget periods are unavailable', 404);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const userId = access.access.userId;
    const workspaceId = access.access.workspaceId;
    const period = await database.query<PeriodRow>(
      'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE id = $1 AND "workspaceId" = $2',
      [c.req.param('id'), workspaceId],
    );
    if (!period.rows[0] || period.rows[0].status !== 'open') {
      return jsonError('not_found', 'Budget period was not found', 404);
    }
    await database.query(
      `UPDATE "budget_period" SET status = 'closed' WHERE id = $1 AND "workspaceId" = $2`,
      [period.rows[0].id, workspaceId],
    );
    await writeBudgetAudit(database, {
      userId,
      workspaceId,
      action: 'budget.period.close',
      entityType: 'budget_period',
      entityId: period.rows[0].id,
    });
    return c.json({
      ...serializePeriod(period.rows[0]),
      status: 'closed',
    });
  });

  app.get('/api/budget/tags', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget tags are unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<{ id: string; name: string }>(
      'SELECT id, name FROM "tag" WHERE "workspaceId" = $1 ORDER BY name',
      [access.access.workspaceId],
    );
    return c.json({ tags: rows.rows });
  });

  app.post('/api/budget/tags', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget tags are unavailable', 404);
    }
    const parsed = z
      .object({ name: z.string().trim().min(1) })
      .safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Tag is invalid', 400);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const id = crypto.randomUUID();
    await database.query(
      'INSERT INTO "tag" (id, "userId", "workspaceId", name) VALUES ($1, $2, $3, $4)',
      [id, access.access.userId, access.access.workspaceId, parsed.data.name],
    );
    return c.json({ id, name: parsed.data.name });
  });

  app.post('/api/budget/transactions/:id/tags', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Budget tags are unavailable', 404);
    }
    const parsed = z
      .object({ tagId: z.string().min(1) })
      .safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Tag assignment is invalid', 400);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const workspaceId = access.access.workspaceId;
    const transaction = await database.query<{ id: string }>(
      'SELECT id FROM "ledger_transaction" WHERE id = $1 AND "workspaceId" = $2',
      [c.req.param('id'), workspaceId],
    );
    const tag = await database.query<{ id: string }>(
      'SELECT id FROM "tag" WHERE id = $1 AND "workspaceId" = $2',
      [parsed.data.tagId, workspaceId],
    );
    if (!transaction.rows[0] || !tag.rows[0]) {
      return jsonError('not_found', 'Tag assignment target was not found', 404);
    }
    await database.query(
      `INSERT INTO "transaction_tag" ("transactionId", "tagId", "workspaceId")
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [transaction.rows[0].id, tag.rows[0].id, workspaceId],
    );
    return c.json({
      transactionId: transaction.rows[0].id,
      tagId: tag.rows[0].id,
    });
  });

  app.get('/api/budget/watchlists', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Watchlists are unavailable', 404);
    }
    const access = await scoped(c.req.raw.headers, result.session.user.id);
    if ('error' in access) {
      return access.error;
    }
    const rows = await database.query<{
      id: string;
      name: string;
      tagId: string | null;
      categoryId: string | null;
      payee: string | null;
      periodAmountMinor: string | number | null;
    }>(
      `SELECT id, name, "tagId", "categoryId", payee, "periodAmountMinor"
       FROM "watchlist" WHERE "workspaceId" = $1 ORDER BY name`,
      [access.access.workspaceId],
    );
    return c.json({
      watchlists: rows.rows.map((row) => ({
        id: row.id,
        name: row.name,
        tagId: row.tagId,
        categoryId: row.categoryId,
        payee: row.payee,
        periodAmountMinor:
          row.periodAmountMinor === null
            ? null
            : asSafeInteger(row.periodAmountMinor),
      })),
    });
  });

  app.post('/api/budget/watchlists', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Watchlists are unavailable', 404);
    }
    const parsed = z
      .object({
        name: z.string().trim().min(1),
        tagId: z.string().min(1).optional(),
        categoryId: z.string().min(1).optional(),
        payee: z.string().trim().min(1).optional(),
        periodAmountMinor: z.number().int().nonnegative().optional(),
      })
      .safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Watchlist is invalid', 400);
    }
    if (!parsed.data.tagId && !parsed.data.categoryId && !parsed.data.payee) {
      return jsonError('invalid_request', 'Watchlist is invalid', 400);
    }
    const access = await scoped(
      c.req.raw.headers,
      result.session.user.id,
      true,
    );
    if ('error' in access) {
      return access.error;
    }
    const id = crypto.randomUUID();
    await database.query(
      `INSERT INTO "watchlist"
        (id, "userId", "workspaceId", name, "tagId", "categoryId", payee, "periodAmountMinor")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        access.access.userId,
        access.access.workspaceId,
        parsed.data.name,
        parsed.data.tagId ?? null,
        parsed.data.categoryId ?? null,
        parsed.data.payee ?? null,
        parsed.data.periodAmountMinor ?? null,
      ],
    );
    return c.json({
      id,
      name: parsed.data.name,
      tagId: parsed.data.tagId ?? null,
      categoryId: parsed.data.categoryId ?? null,
      payee: parsed.data.payee ?? null,
      periodAmountMinor: parsed.data.periodAmountMinor ?? null,
    });
  });
}

async function seedRolloverFromPreviousPeriod(
  database: Pool,
  userId: string,
  workspaceId: string,
  periodId: string,
  currency: string,
  nextBounds: BudgetPeriodBounds,
): Promise<void> {
  const previous = await database.query<PeriodRow>(
    `SELECT id, "startOn", "endOn", currency, status
     FROM "budget_period"
     WHERE "workspaceId" = $1 AND status = 'closed' AND "endOn" < $2
     ORDER BY "endOn" DESC LIMIT 1`,
    [workspaceId, nextBounds.startOn],
  );
  if (!previous.rows[0]) {
    return;
  }
  const summary = await buildEnvelopeSummaries(
    database,
    workspaceId,
    previous.rows[0],
  );
  for (const envelope of summary) {
    const carry = rolloverMinor(envelope.rolloverMode, envelope.availableMinor);
    if (carry === 0) {
      continue;
    }
    await database.query(
      `INSERT INTO "budget_allocation"
        (id, "userId", "workspaceId", "periodId", "envelopeId", "allocatedMinor", "rolloverMinor", currency)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7)`,
      [
        crypto.randomUUID(),
        userId,
        workspaceId,
        periodId,
        envelope.id,
        carry,
        currency,
      ],
    );
  }
}

async function buildEnvelopeSummaries(
  database: Pool,
  userId: string,
  period: PeriodRow,
) {
  const bounds = {
    startOn: asDateOnly(period.startOn),
    endOn: asDateOnly(period.endOn),
  };
  const activity = await loadConvertedActivity(
    database,
    userId,
    period.currency,
  );
  const envelopes = await database.query<EnvelopeRow>(
    `SELECT id, name, "categoryId", "rolloverMode", archived
     FROM "envelope" WHERE "workspaceId" = $1 AND archived = false ORDER BY name`,
    [userId],
  );
  const allocations = await database.query<{
    envelopeId: string;
    allocatedMinor: string | number;
    rolloverMinor: string | number;
  }>(
    `SELECT "envelopeId", "allocatedMinor", "rolloverMinor"
     FROM "budget_allocation" WHERE "workspaceId" = $1 AND "periodId" = $2`,
    [userId, period.id],
  );
  const transfers = await database.query<{
    fromEnvelopeId: string;
    toEnvelopeId: string;
    amountMinor: string | number;
  }>(
    `SELECT "fromEnvelopeId", "toEnvelopeId", "amountMinor"
     FROM "envelope_transfer" WHERE "workspaceId" = $1 AND "periodId" = $2`,
    [userId, period.id],
  );

  return envelopes.rows.map((envelope) => {
    const allocation = allocations.rows.find(
      (row) => row.envelopeId === envelope.id,
    );
    const allocatedMinor = allocation
      ? asSafeInteger(allocation.allocatedMinor)
      : 0;
    const rollover = allocation ? asSafeInteger(allocation.rolloverMinor) : 0;
    const transferNet = transfers.rows.reduce((sum, transfer) => {
      const amount = asSafeInteger(transfer.amountMinor);
      if (transfer.toEnvelopeId === envelope.id) {
        return sum + amount;
      }
      if (transfer.fromEnvelopeId === envelope.id) {
        return sum - amount;
      }
      return sum;
    }, 0);
    const spentMinor = envelope.categoryId
      ? spentForCategory(activity.lines, envelope.categoryId, bounds)
      : 0;
    return {
      id: envelope.id,
      name: envelope.name,
      categoryId: envelope.categoryId,
      rolloverMode: envelope.rolloverMode,
      allocatedMinor,
      rolloverMinor: rollover,
      spentMinor,
      availableMinor: envelopeAvailable({
        allocatedMinor: allocatedMinor + transferNet,
        rolloverMinor: rollover,
        spentMinor,
      }),
    };
  });
}

async function loadConvertedActivity(
  database: Pool,
  userId: string,
  budgetCurrency: string,
): Promise<{
  lines: BudgetActivityLine[];
  unconverted: Array<{
    transactionId: string;
    amountMinor: number;
    currency: string;
  }>;
}> {
  const transactions = await database.query<{
    id: string;
    date: Date | string;
    source: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    categoryId: string | null;
    transferId: string | null;
    reversed: boolean;
    excludedFromBudget: boolean;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT t.id, j.date, j.source, t."originalAmountMinor", t."originalCurrency",
            t."categoryId", t."transferId", t.reversed, t."excludedFromBudget",
            j."fxBaseCurrency", j."fxQuoteCurrency", j."fxNumerator", j."fxDenominator"
     FROM "ledger_transaction" t
     INNER JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t."workspaceId" = $1`,
    [userId],
  );
  const splits = await database.query<{
    transactionId: string;
    categoryId: string;
    amountMinor: string | number;
  }>(
    `SELECT s."transactionId", s."categoryId", s."amountMinor"
     FROM "ledger_transaction_split" s
     INNER JOIN "ledger_transaction" t ON t.id = s."transactionId"
     WHERE t."workspaceId" = $1`,
    [userId],
  );

  const lines: BudgetActivityLine[] = [];
  const unconverted: Array<{
    transactionId: string;
    amountMinor: number;
    currency: string;
  }> = [];

  for (const row of transactions.rows) {
    const kind = kindFromSource(row.source, row.transferId);
    const snapshot: BudgetFxSnapshot | null =
      row.fxBaseCurrency &&
      row.fxQuoteCurrency &&
      row.fxNumerator !== null &&
      row.fxDenominator !== null
        ? {
            baseCurrency: row.fxBaseCurrency,
            quoteCurrency: row.fxQuoteCurrency,
            numerator: asSafeInteger(row.fxNumerator),
            denominator: asSafeInteger(row.fxDenominator),
          }
        : null;
    const amountMinor = asSafeInteger(row.originalAmountMinor);
    const converted = convertBudgetAmount({
      amountMinor,
      currency: row.originalCurrency,
      budgetCurrency,
      snapshot,
    });
    if (converted.status === 'unconverted') {
      unconverted.push({
        transactionId: row.id,
        amountMinor,
        currency: row.originalCurrency,
      });
      continue;
    }
    const rowSplits = splits.rows
      .filter((split) => split.transactionId === row.id)
      .map((split) => {
        const splitConverted = convertBudgetAmount({
          amountMinor: asSafeInteger(split.amountMinor),
          currency: row.originalCurrency,
          budgetCurrency,
          snapshot,
        });
        return {
          categoryId: split.categoryId,
          amountMinor:
            splitConverted.status === 'converted'
              ? splitConverted.amountMinor
              : asSafeInteger(split.amountMinor),
        };
      });
    lines.push({
      kind,
      postedOn: asDateOnly(row.date),
      amountMinor: converted.amountMinor,
      categoryId: row.categoryId,
      splits: rowSplits,
      reversed: row.reversed,
      excludedFromBudget: row.excludedFromBudget,
    });
  }

  return { lines, unconverted };
}

async function loadWatchlistSummaries(
  database: Pool,
  userId: string,
  period: PeriodRow,
) {
  const bounds = {
    startOn: asDateOnly(period.startOn),
    endOn: asDateOnly(period.endOn),
  };
  const lists = await database.query<{
    id: string;
    name: string;
    tagId: string | null;
    categoryId: string | null;
    payee: string | null;
    periodAmountMinor: string | number | null;
  }>(
    `SELECT id, name, "tagId", "categoryId", payee, "periodAmountMinor"
     FROM "watchlist" WHERE "workspaceId" = $1 ORDER BY name`,
    [userId],
  );
  const lines = await loadWatchlistActivity(database, userId, period.currency);
  return lists.rows.map((list) => {
    const filter = {
      tagId: list.tagId,
      categoryId: list.categoryId,
      payee: list.payee,
    };
    const totalMinor = watchlistPeriodTotal(lines, filter, bounds);
    const periodAmountMinor =
      list.periodAmountMinor === null
        ? null
        : asSafeInteger(list.periodAmountMinor);
    return {
      id: list.id,
      name: list.name,
      totalMinor,
      periodAmountMinor,
      breached: watchlistBreached(totalMinor, periodAmountMinor),
      matches: lines
        .filter(
          (line) =>
            line.postedOn >= bounds.startOn &&
            line.postedOn <= bounds.endOn &&
            matchesWatchlist(line, filter),
        )
        .map((line) => ({
          transactionId: line.transactionId,
          payee: line.payee,
          amountMinor: line.amountMinor,
        })),
    };
  });
}

async function loadBudgetAlerts(
  database: Pool,
  userId: string,
  period: PeriodRow,
  envelopes: Array<{ id: string; name: string; availableMinor: number }>,
) {
  const alerts: Array<{
    kind: string;
    envelopeId?: string;
    watchlistId?: string;
  }> = [];
  for (const envelope of envelopes) {
    if (envelope.availableMinor < 0) {
      alerts.push({ kind: 'envelope_overspend', envelopeId: envelope.id });
    }
  }
  const watchlists = await loadWatchlistSummaries(database, userId, period);
  for (const watchlist of watchlists) {
    if (watchlist.breached) {
      alerts.push({ kind: 'watchlist_breach', watchlistId: watchlist.id });
    }
  }
  return alerts;
}

async function loadWatchlistActivity(
  database: Pool,
  userId: string,
  budgetCurrency: string,
): Promise<Array<WatchlistActivityLine & { transactionId: string }>> {
  const transactions = await database.query<{
    id: string;
    payee: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    categoryId: string | null;
    reversed: boolean;
    excludedFromBudget: boolean;
    date: Date | string;
    source: string;
    transferId: string | null;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT t.id, t.payee, t."originalAmountMinor", t."originalCurrency", t."categoryId",
            t.reversed, t."excludedFromBudget", j.date, j.source, t."transferId",
            j."fxBaseCurrency", j."fxQuoteCurrency", j."fxNumerator", j."fxDenominator"
     FROM "ledger_transaction" t
     INNER JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t."workspaceId" = $1`,
    [userId],
  );
  const tags = await database.query<{ transactionId: string; tagId: string }>(
    `SELECT tt."transactionId", tt."tagId"
     FROM "transaction_tag" tt
     INNER JOIN "ledger_transaction" t ON t.id = tt."transactionId"
     WHERE t."workspaceId" = $1`,
    [userId],
  );
  const splits = await database.query<{
    transactionId: string;
    categoryId: string;
    amountMinor: string | number;
  }>(
    `SELECT s."transactionId", s."categoryId", s."amountMinor"
     FROM "ledger_transaction_split" s
     INNER JOIN "ledger_transaction" t ON t.id = s."transactionId"
     WHERE t."workspaceId" = $1`,
    [userId],
  );

  const merchantRows = await database.query<{
    transactionId: string;
    displayName: string;
  }>(
    `SELECT tm."transactionId", m."displayName"
     FROM "transaction_merchant" tm
     INNER JOIN merchant m ON m.id = tm."merchantId"
     WHERE tm."workspaceId" = $1`,
    [userId],
  );
  const merchantNames = new Map(
    merchantRows.rows.map((row) => [row.transactionId, row.displayName]),
  );

  const lines: Array<WatchlistActivityLine & { transactionId: string }> = [];
  for (const row of transactions.rows) {
    const snapshot: BudgetFxSnapshot | null =
      row.fxBaseCurrency &&
      row.fxQuoteCurrency &&
      row.fxNumerator !== null &&
      row.fxDenominator !== null
        ? {
            baseCurrency: row.fxBaseCurrency,
            quoteCurrency: row.fxQuoteCurrency,
            numerator: asSafeInteger(row.fxNumerator),
            denominator: asSafeInteger(row.fxDenominator),
          }
        : null;
    const convertedAmount = convertBudgetAmount({
      amountMinor: asSafeInteger(row.originalAmountMinor),
      currency: row.originalCurrency,
      budgetCurrency,
      snapshot,
    });
    if (convertedAmount.status !== 'converted') {
      continue;
    }
    const rowSplits = splits.rows
      .filter((split) => split.transactionId === row.id)
      .map((split) => {
        const splitConverted = convertBudgetAmount({
          amountMinor: asSafeInteger(split.amountMinor),
          currency: row.originalCurrency,
          budgetCurrency,
          snapshot,
        });
        return {
          categoryId: split.categoryId,
          amountMinor:
            splitConverted.status === 'converted'
              ? splitConverted.amountMinor
              : asSafeInteger(split.amountMinor),
        };
      });
    lines.push({
      transactionId: row.id,
      kind: kindFromSource(row.source, row.transferId),
      postedOn: asDateOnly(row.date),
      amountMinor: convertedAmount.amountMinor,
      categoryId: row.categoryId,
      splits: rowSplits,
      reversed: row.reversed,
      excludedFromBudget: row.excludedFromBudget,
      tagIds: tags.rows
        .filter((tag) => tag.transactionId === row.id)
        .map((tag) => tag.tagId),
      payee: row.payee,
      merchantName: merchantNames.get(row.id) ?? null,
    });
  }
  return lines;
}

async function writeBudgetAudit(
  database: Pool,
  input: {
    userId: string;
    workspaceId?: string;
    action: string;
    entityType: string;
    entityId: string;
  },
): Promise<void> {
  const workspaceId = await workspaceIdForActor(
    database,
    input.userId,
    input.workspaceId,
  );
  await database.query(
    `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      crypto.randomUUID(),
      input.userId,
      workspaceId,
      input.userId,
      input.action,
      input.entityType,
      input.entityId,
    ],
  );
}

export async function loadOwnerBudgetExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const periods = await database.query(
    `SELECT id, "startOn", "endOn", currency, status, "createdAt"
     FROM "budget_period" WHERE "workspaceId" = $1 ORDER BY "startOn", id`,
    [workspaceId],
  );
  const envelopes = await database.query(
    `SELECT id, name, "categoryId", "rolloverMode", archived, "createdAt"
     FROM "envelope" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  const allocations = await database.query(
    `SELECT id, "periodId", "envelopeId", "allocatedMinor", "rolloverMinor", currency
     FROM "budget_allocation" WHERE "workspaceId" = $1 ORDER BY id`,
    [workspaceId],
  );
  const transfers = await database.query(
    `SELECT id, "periodId", "fromEnvelopeId", "toEnvelopeId", "amountMinor", currency, "createdAt"
     FROM "envelope_transfer" WHERE "workspaceId" = $1 ORDER BY "createdAt", id`,
    [workspaceId],
  );
  const tags = await database.query(
    `SELECT id, name, "createdAt" FROM "tag" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  const transactionTags = await database.query(
    `SELECT tt."transactionId", tt."tagId"
     FROM "transaction_tag" tt
     INNER JOIN "tag" t ON t.id = tt."tagId"
     WHERE t."workspaceId" = $1`,
    [workspaceId],
  );
  const watchlists = await database.query(
    `SELECT id, name, "tagId", "categoryId", payee, "periodAmountMinor", currency, "createdAt"
     FROM "watchlist" WHERE "workspaceId" = $1 ORDER BY name, id`,
    [workspaceId],
  );
  return {
    budgetPeriods: periods.rows,
    envelopes: envelopes.rows,
    budgetAllocations: allocations.rows,
    envelopeTransfers: transfers.rows,
    tags: tags.rows,
    transactionTags: transactionTags.rows,
    watchlists: watchlists.rows,
  };
}

export async function loadOwnerBudgetPeriodReport(
  database: Pool,
  userId: string,
  periodId?: string | null,
  workspaceId?: string,
): Promise<
  | { status: 'unavailable' }
  | {
      status: 'available';
      periodId: string;
      envelopes: Array<{
        id: string;
        name: string;
        allocatedMinor: number;
        spentMinor: number;
        remainingMinor: number;
      }>;
    }
> {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const period = periodId
    ? await database.query<PeriodRow>(
        'SELECT id, "startOn", "endOn", currency, status FROM "budget_period" WHERE id = $1 AND "workspaceId" = $2',
        [periodId, workspaceId],
      )
    : await database.query<PeriodRow>(
        `SELECT id, "startOn", "endOn", currency, status
         FROM "budget_period" WHERE "workspaceId" = $1 AND status = 'open'
         ORDER BY "startOn" DESC LIMIT 1`,
        [workspaceId],
      );
  if (!period.rows[0]) {
    return { status: 'unavailable' };
  }
  const bounds = {
    startOn: asDateOnly(period.rows[0].startOn),
    endOn: asDateOnly(period.rows[0].endOn),
  };
  const activity = await loadConvertedActivity(
    database,
    workspaceId,
    period.rows[0].currency,
  );
  const envelopes = await database.query<EnvelopeRow>(
    `SELECT id, name, "categoryId", "rolloverMode", archived
     FROM "envelope" WHERE "workspaceId" = $1 AND archived = false ORDER BY name`,
    [workspaceId],
  );
  const allocations = await database.query<{
    envelopeId: string;
    allocatedMinor: string | number;
    rolloverMinor: string | number;
  }>(
    `SELECT "envelopeId", "allocatedMinor", "rolloverMinor"
     FROM "budget_allocation" WHERE "workspaceId" = $1 AND "periodId" = $2`,
    [workspaceId, period.rows[0].id],
  );
  const transfers = await database.query<{
    fromEnvelopeId: string;
    toEnvelopeId: string;
    amountMinor: string | number;
  }>(
    `SELECT "fromEnvelopeId", "toEnvelopeId", "amountMinor"
     FROM "envelope_transfer" WHERE "workspaceId" = $1 AND "periodId" = $2`,
    [workspaceId, period.rows[0].id],
  );
  return {
    status: 'available',
    periodId: period.rows[0].id,
    envelopes: envelopes.rows.map((envelope) => {
      const allocation = allocations.rows.find(
        (row) => row.envelopeId === envelope.id,
      );
      const allocatedMinor = allocation
        ? asSafeInteger(allocation.allocatedMinor)
        : 0;
      const rolloverMinor = allocation
        ? asSafeInteger(allocation.rolloverMinor)
        : 0;
      const transferNet = transfers.rows.reduce((sum, transfer) => {
        const amount = asSafeInteger(transfer.amountMinor);
        if (transfer.toEnvelopeId === envelope.id) {
          return sum + amount;
        }
        if (transfer.fromEnvelopeId === envelope.id) {
          return sum - amount;
        }
        return sum;
      }, 0);
      const spentMinor = envelope.categoryId
        ? spentForCategory(activity.lines, envelope.categoryId, bounds)
        : 0;
      return {
        id: envelope.id,
        name: envelope.name,
        allocatedMinor,
        spentMinor,
        remainingMinor: envelopeAvailable({
          allocatedMinor: allocatedMinor + transferNet,
          rolloverMinor,
          spentMinor,
        }),
      };
    }),
  };
}

export async function loadOwnerBudgetSignals(
  database: Pool,
  userId: string,
  workspaceId?: string,
): Promise<{
  periodOpen: boolean;
  envelopes: Array<{ id: string; name: string; remainingMinor: number }>;
  watchlistBreaches: Array<{ id: string; name: string }>;
}> {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const period = await database.query<PeriodRow>(
    `SELECT id, "startOn", "endOn", currency, status
     FROM "budget_period" WHERE "workspaceId" = $1 AND status = 'open'
     ORDER BY "startOn" DESC LIMIT 1`,
    [workspaceId],
  );
  if (!period.rows[0]) {
    return { periodOpen: false, envelopes: [], watchlistBreaches: [] };
  }
  const bounds = {
    startOn: asDateOnly(period.rows[0].startOn),
    endOn: asDateOnly(period.rows[0].endOn),
  };
  const activity = await loadConvertedActivity(
    database,
    workspaceId,
    period.rows[0].currency,
  );
  const envelopes = await database.query<EnvelopeRow>(
    `SELECT id, name, "categoryId", "rolloverMode", archived
     FROM "envelope" WHERE "workspaceId" = $1 AND archived = false ORDER BY name`,
    [workspaceId],
  );
  const allocations = await database.query<{
    envelopeId: string;
    allocatedMinor: string | number;
    rolloverMinor: string | number;
  }>(
    `SELECT "envelopeId", "allocatedMinor", "rolloverMinor"
     FROM "budget_allocation" WHERE "workspaceId" = $1 AND "periodId" = $2`,
    [workspaceId, period.rows[0].id],
  );
  const transfers = await database.query<{
    fromEnvelopeId: string;
    toEnvelopeId: string;
    amountMinor: string | number;
  }>(
    `SELECT "fromEnvelopeId", "toEnvelopeId", "amountMinor"
     FROM "envelope_transfer" WHERE "workspaceId" = $1 AND "periodId" = $2`,
    [workspaceId, period.rows[0].id],
  );
  const remaining = envelopes.rows.map((envelope) => {
    const allocation = allocations.rows.find(
      (row) => row.envelopeId === envelope.id,
    );
    const allocatedMinor = allocation
      ? asSafeInteger(allocation.allocatedMinor)
      : 0;
    const rolloverMinor = allocation
      ? asSafeInteger(allocation.rolloverMinor)
      : 0;
    const transferNet = transfers.rows.reduce((sum, transfer) => {
      const amount = asSafeInteger(transfer.amountMinor);
      if (transfer.toEnvelopeId === envelope.id) {
        return sum + amount;
      }
      if (transfer.fromEnvelopeId === envelope.id) {
        return sum - amount;
      }
      return sum;
    }, 0);
    const spentMinor = envelope.categoryId
      ? spentForCategory(activity.lines, envelope.categoryId, bounds)
      : 0;
    return {
      id: envelope.id,
      name: envelope.name,
      remainingMinor: envelopeAvailable({
        allocatedMinor: allocatedMinor + transferNet,
        rolloverMinor,
        spentMinor,
      }),
    };
  });
  const watchlists = await loadWatchlistSummaries(
    database,
    workspaceId,
    period.rows[0],
  );
  return {
    periodOpen: true,
    envelopes: remaining,
    watchlistBreaches: watchlists
      .filter((watchlist) => watchlist.breached)
      .map((watchlist) => ({ id: watchlist.id, name: watchlist.name })),
  };
}

function kindFromSource(
  source: string,
  transferId: string | null,
): BudgetActivityKind {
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
