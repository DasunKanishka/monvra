import {
  detectRecurringCandidates,
  visibleRecurringCandidates,
  type RecurrenceCadence,
  type RecurrenceHistoryKind,
  type RecurrenceHistoryRow,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { asDateOnly } from './fx.js';
import { jsonError } from './errors.js';
import { createPlanningBill } from './planning.js';
import { requireWorkspaceAccess } from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

type HistoryQueryRow = {
  id: string;
  payee: string;
  originalAmountMinor: string | number;
  originalCurrency: string;
  categoryId: string | null;
  transferId: string | null;
  reversed: boolean;
  financialAccountId: string;
  date: Date | string;
  source: string;
  accountName: string;
  merchantId: string | null;
  merchantName: string | null;
  direction: string;
};

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

function historyKind(source: string): RecurrenceHistoryKind {
  if (
    source === 'expense' ||
    source === 'transfer' ||
    source === 'card_payment' ||
    source === 'income' ||
    source === 'refund' ||
    source === 'opening_balance'
  ) {
    return source;
  }
  return 'expense';
}

export async function loadWorkspaceHistory(
  database: Pool,
  workspaceId: string,
): Promise<RecurrenceHistoryRow[]> {
  const rows = await database.query<HistoryQueryRow>(
    `SELECT t.id, t.payee, t."originalAmountMinor", t."originalCurrency", t."categoryId",
            t."transferId", t.reversed, t."financialAccountId", j.date, j.source,
            fa.name AS "accountName", tm."merchantId", m."displayName" AS "merchantName",
            p.direction
     FROM "ledger_transaction" t
     JOIN "journal_entry" j ON j.id = t."journalId"
     JOIN "financial_account" fa ON fa.id = t."financialAccountId"
     JOIN "posting" p ON p."journalId" = t."journalId" AND p."ledgerAccountId" = fa."ledgerAccountId"
     LEFT JOIN "transaction_merchant" tm ON tm."transactionId" = t.id
     LEFT JOIN "merchant" m ON m.id = tm."merchantId"
     WHERE t."workspaceId" = $1`,
    [workspaceId],
  );

  const history: RecurrenceHistoryRow[] = [];
  const transfers = new Map<string, HistoryQueryRow[]>();
  for (const row of rows.rows) {
    const kind = historyKind(row.source);
    if ((kind === 'transfer' || kind === 'card_payment') && row.transferId) {
      const group = transfers.get(row.transferId) ?? [];
      group.push(row);
      transfers.set(row.transferId, group);
      continue;
    }
    history.push({
      id: row.id,
      postedOn: asDateOnly(row.date),
      amountMinor: asSafeInteger(row.originalAmountMinor),
      currency: row.originalCurrency,
      kind,
      merchantId: row.merchantId,
      merchantName: row.merchantName,
      payee: row.payee,
      categoryId: row.categoryId,
      sourceAccountId: row.financialAccountId,
      destinationAccountId: null,
      sourceAccountName: row.accountName,
      destinationAccountName: null,
      reversed: row.reversed,
    });
  }

  for (const group of transfers.values()) {
    const source = group.find((row) => row.direction === 'credit');
    const destination = group.find((row) => row.direction === 'debit');
    if (!source || !destination) {
      continue;
    }
    const kind = historyKind(source.source);
    if (kind !== 'transfer' && kind !== 'card_payment') {
      continue;
    }
    history.push({
      id: source.id,
      postedOn: asDateOnly(source.date),
      amountMinor: asSafeInteger(source.originalAmountMinor),
      currency: source.originalCurrency,
      kind,
      merchantId: source.merchantId,
      merchantName: source.merchantName,
      payee: source.payee,
      categoryId: source.categoryId,
      sourceAccountId: source.financialAccountId,
      destinationAccountId: destination.financialAccountId,
      sourceAccountName: source.accountName,
      destinationAccountName: destination.accountName,
      reversed: source.reversed || destination.reversed,
    });
  }

  return history;
}

export async function loadVisibleCandidates(
  database: Pool,
  workspaceId: string,
) {
  const history = await loadWorkspaceHistory(database, workspaceId);
  const bills = await database.query<{
    name: string;
    expectedAmountMinor: string | number;
    currency: string;
    cadence: RecurrenceCadence;
    archived: boolean;
  }>(
    `SELECT name, "expectedAmountMinor", currency, cadence, archived
     FROM "recurring_bill" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const dismissals = await database.query<{
    groupKey: string;
    amountMinor: string | number;
    currency: string;
    cadence: RecurrenceCadence;
    evidenceIds: string;
  }>(
    `SELECT "groupKey", "amountMinor", currency, cadence, "evidenceIds"
     FROM "recurrence_dismissal" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  return visibleRecurringCandidates({
    candidates: detectRecurringCandidates(history),
    bills: bills.rows.map((bill) => ({
      name: bill.name,
      expectedAmountMinor: asSafeInteger(bill.expectedAmountMinor),
      currency: bill.currency,
      cadence: bill.cadence,
      archived: bill.archived,
    })),
    dismissals: dismissals.rows.map((dismissal) => ({
      groupKey: dismissal.groupKey,
      amountMinor: asSafeInteger(dismissal.amountMinor),
      currency: dismissal.currency,
      cadence: dismissal.cadence,
      evidenceIds: JSON.parse(dismissal.evidenceIds) as string[],
    })),
  });
}

export function registerRecurrenceRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
): void {
  const { database, requireEnrolledSession } = options;

  app.get('/api/planning/recurrence', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    if (!database) {
      return jsonError('not_found', 'Recurrence detection is unavailable', 404);
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Recurrence detection is unavailable', 404),
      false,
    );
    if ('error' in access) {
      return access.error;
    }
    const candidates = await loadVisibleCandidates(
      database,
      access.access.workspaceId,
    );
    return c.json({ candidates });
  });

  const candidateSchema = z.object({
    candidateId: z.string().min(1),
  });

  async function writeCandidate(headers: Headers, userId: string) {
    if (!database) {
      return {
        error: jsonError(
          'not_found',
          'Recurrence detection is unavailable',
          404,
        ),
      };
    }
    const access = await requireWorkspaceAccess(
      database,
      headers,
      userId,
      jsonError('not_found', 'Recurrence detection is unavailable', 404),
      true,
    );
    if ('error' in access) {
      return { error: access.error };
    }
    return { workspaceId: access.access.workspaceId };
  }

  app.post('/api/planning/recurrence/accept', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    const parsed = candidateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Candidate is invalid', 400);
    }
    const access = await writeCandidate(
      c.req.raw.headers,
      result.session.user.id,
    );
    if ('error' in access) {
      return access.error;
    }
    const candidates = await loadVisibleCandidates(
      database!,
      access.workspaceId,
    );
    const candidate = candidates.find(
      (row) => row.id === parsed.data.candidateId,
    );
    if (!candidate) {
      return jsonError('not_found', 'Candidate is unavailable', 404);
    }
    const bill = await createPlanningBill(database!, {
      userId: result.session.user.id,
      workspaceId: access.workspaceId,
      name: candidate.name,
      expectedAmountMinor: candidate.amountMinor,
      currency: candidate.currency,
      cadence: candidate.cadence,
      nextDueOn: candidate.nextDueOn,
      categoryId: candidate.categoryId,
      sourceAccountId: candidate.sourceAccountId,
    });
    await database!.query(
      `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        result.session.user.id,
        access.workspaceId,
        result.session.user.id,
        'planning.recurrence.accept',
        'recurring_bill',
        bill?.id ?? candidate.id,
      ],
    );
    return c.json(bill);
  });

  app.post('/api/planning/recurrence/dismiss', async (c) => {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result.error;
    }
    const parsed = candidateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid_request', 'Candidate is invalid', 400);
    }
    const access = await writeCandidate(
      c.req.raw.headers,
      result.session.user.id,
    );
    if ('error' in access) {
      return access.error;
    }
    const candidates = await loadVisibleCandidates(
      database!,
      access.workspaceId,
    );
    const candidate = candidates.find(
      (row) => row.id === parsed.data.candidateId,
    );
    if (!candidate) {
      return jsonError('not_found', 'Candidate is unavailable', 404);
    }
    const dismissalId = crypto.randomUUID();
    await database!.query(
      `INSERT INTO "recurrence_dismissal"
        (id, "userId", "workspaceId", "groupKey", "amountMinor", currency, cadence, "evidenceIds")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        dismissalId,
        result.session.user.id,
        access.workspaceId,
        candidate.groupKey,
        candidate.amountMinor,
        candidate.currency,
        candidate.cadence,
        JSON.stringify([...candidate.evidenceIds].sort()),
      ],
    );
    await database!.query(
      `INSERT INTO "audit_event" (id, "userId", "workspaceId", actor, action, "entityType", "entityId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        result.session.user.id,
        access.workspaceId,
        result.session.user.id,
        'planning.recurrence.dismiss',
        'recurrence_dismissal',
        dismissalId,
      ],
    );
    return c.json({ ok: true });
  });
}
