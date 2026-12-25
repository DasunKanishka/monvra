import {
  businessProfitAndLoss,
  convertMoney,
  createMoney,
  createRateRatio,
  estimateMileageMinor,
  estimateTax,
  invoicePaymentMatches,
  invoiceTotalMinor,
  isCurrencyCode,
  parseKilometresToMetres,
  yearOfAssessmentRange,
  type BusinessPostedRow,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { asDateOnly } from './fx.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const profileCreateSchema = z.object({
  name: z.string().trim().min(1),
  notes: z.string().optional(),
  defaultCurrency: z.string().optional(),
});

const accountLinkSchema = z.object({
  financialAccountId: z.string().min(1),
});

const clientCreateSchema = z.object({
  businessId: z.string().min(1),
  name: z.string().trim().min(1),
  contactNote: z.string().optional(),
});

const invoiceCreateSchema = z.object({
  businessId: z.string().min(1),
  clientId: z.string().min(1),
  issuedOn: dateSchema,
  dueOn: dateSchema.optional(),
  currency: z.string().optional(),
  lines: z
    .array(
      z.object({
        description: z.string().trim().min(1),
        amountMinor: z.number().int().positive(),
      }),
    )
    .min(1),
});

const linkSchema = z.object({
  transactionId: z.string().min(1),
});

const mileageCreateSchema = z.object({
  businessId: z.string().min(1),
  tripOn: dateSchema,
  kilometres: z.string().min(1),
  purpose: z.string().trim().min(1),
  clientId: z.string().min(1).optional(),
  rateMinorPerKilometre: z.number().int().positive().optional(),
});

const taxTableCreateSchema = z.object({
  jurisdiction: z.string().trim().min(1),
  yearOfAssessment: z.string().regex(/^\d{4}\/\d{4}$/),
  effectiveOn: dateSchema,
  sourceCitation: z.string().trim().min(1),
  personalReliefMinor: z.number().int().nonnegative(),
  currency: z.string().optional(),
  bands: z
    .array(
      z.object({
        thresholdMinor: z.number().int().nonnegative(),
        rateBps: z.number().int().nonnegative(),
      }),
    )
    .min(1),
});

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Value exceeds safe integer range');
  }
  return parsed;
}

async function ownerCurrency(database: Pool, userId: string): Promise<string> {
  const preference = await database.query<{ primaryCurrency: string }>(
    'SELECT "primaryCurrency" FROM "user" WHERE id = $1',
    [userId],
  );
  return preference.rows[0]?.primaryCurrency ?? 'LKR';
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

async function requireOwnedBusiness(
  database: Pool,
  workspaceId: string,
  businessId: string,
): Promise<{ id: string; defaultCurrency: string } | null> {
  const rows = await database.query<{ id: string; defaultCurrency: string }>(
    `SELECT id, "defaultCurrency" FROM "business_profile"
     WHERE id = $1 AND "workspaceId" = $2`,
    [businessId, workspaceId],
  );
  return rows.rows[0] ?? null;
}

async function linkedAccountIds(
  database: Pool,
  workspaceId: string,
  businessId: string,
): Promise<string[]> {
  const rows = await database.query<{ financialAccountId: string }>(
    `SELECT "financialAccountId" FROM "business_account_link"
     WHERE "workspaceId" = $1 AND "businessId" = $2`,
    [workspaceId, businessId],
  );
  return rows.rows.map((row) => row.financialAccountId);
}

function derivedInvoiceStatus(
  status: string,
  linkedReversed: boolean | null,
): string {
  if (status === 'paid' && linkedReversed) {
    return 'sent';
  }
  return status;
}

async function loadPostedBusinessRows(
  database: Pool,
  workspaceId: string,
  linkedIds: string[],
  fromOn: string,
  toOn: string,
  businessCurrency: string,
): Promise<BusinessPostedRow[]> {
  if (linkedIds.length === 0) {
    return [];
  }
  const rows = await database.query<{
    financialAccountId: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    transferId: string | null;
    reversed: boolean;
    source: string;
    date: Date | string;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT t."financialAccountId", t."originalAmountMinor", t."originalCurrency",
            t."transferId", t.reversed, j.source, j.date,
            j."fxBaseCurrency", j."fxQuoteCurrency", j."fxNumerator", j."fxDenominator"
     FROM "ledger_transaction" t
     JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t."workspaceId" = $1 AND t."financialAccountId" = ANY($2::text[])
       AND j.date >= $3 AND j.date <= $4`,
    [workspaceId, linkedIds, fromOn, toOn],
  );

  return rows.rows.flatMap((row) => {
    const kind =
      row.transferId || row.source === 'transfer'
        ? 'transfer'
        : row.source === 'income'
          ? 'income'
          : row.source === 'expense'
            ? 'expense'
            : null;
    if (!kind) {
      return [];
    }
    const posted: BusinessPostedRow = {
      accountId: row.financialAccountId,
      kind,
      amountMinor: asSafeInteger(row.originalAmountMinor),
      currency: row.originalCurrency,
      postedOn: asDateOnly(row.date),
      reversed: row.reversed,
    };
    if (row.originalCurrency !== businessCurrency) {
      const converted = convertWithSnapshot(row, businessCurrency);
      if (converted !== null) {
        posted.convertedAmountMinor = converted;
        posted.convertedCurrency = businessCurrency;
      }
    }
    return [posted];
  });
}

function convertWithSnapshot(
  row: {
    originalAmountMinor: string | number;
    originalCurrency: string;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  },
  businessCurrency: string,
): number | null {
  if (
    !row.fxBaseCurrency ||
    !row.fxQuoteCurrency ||
    row.fxNumerator === null ||
    row.fxDenominator === null
  ) {
    return null;
  }
  try {
    return convertMoney(
      createMoney(asSafeInteger(row.originalAmountMinor), row.originalCurrency),
      businessCurrency,
      createRateRatio(
        row.fxBaseCurrency,
        row.fxQuoteCurrency,
        asSafeInteger(row.fxNumerator),
        asSafeInteger(row.fxDenominator),
      ),
    ).amountMinor;
  } catch {
    return null;
  }
}

async function accountBalanceMinor(
  database: Pool,
  workspaceId: string,
  accountId: string,
): Promise<number> {
  const result = await database.query<{ balanceMinor: string | number }>(
    `SELECT COALESCE(SUM(
        CASE
          WHEN posted.id IS NULL THEN 0
          WHEN la.type = 'liability' AND posted.direction = 'credit' THEN posted."amountMinor"
          WHEN la.type = 'liability' AND posted.direction = 'debit' THEN -posted."amountMinor"
          WHEN posted.direction = 'debit' THEN posted."amountMinor"
          ELSE -posted."amountMinor"
        END
      ), 0) AS "balanceMinor"
     FROM "financial_account" fa
     JOIN "ledger_account" la ON la.id = fa."ledgerAccountId"
     LEFT JOIN "posting" posted
       ON posted."ledgerAccountId" = la.id
       AND EXISTS (
         SELECT 1 FROM "journal_entry" journal
         WHERE journal.id = posted."journalId" AND journal.status = 'posted'
       )
     WHERE fa.id = $1 AND fa."workspaceId" = $2
     GROUP BY fa.id`,
    [accountId, workspaceId],
  );
  return asSafeInteger(result.rows[0]?.balanceMinor ?? 0);
}

async function loadPostedTransaction(
  database: Pool,
  workspaceId: string,
  transactionId: string,
): Promise<{
  id: string;
  financialAccountId: string;
  amountMinor: number;
  currency: string;
  kind: 'income' | 'expense' | 'transfer' | 'refund' | 'opening_balance';
  reversed: boolean;
} | null> {
  const rows = await database.query<{
    id: string;
    financialAccountId: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    transferId: string | null;
    reversed: boolean;
    source: string;
  }>(
    `SELECT t.id, t."financialAccountId", t."originalAmountMinor", t."originalCurrency",
            t."transferId", t.reversed, j.source
     FROM "ledger_transaction" t
     JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t.id = $1 AND t."workspaceId" = $2`,
    [transactionId, workspaceId],
  );
  const row = rows.rows[0];
  if (!row) {
    return null;
  }
  const kind =
    row.transferId || row.source === 'transfer'
      ? 'transfer'
      : row.source === 'income' ||
          row.source === 'expense' ||
          row.source === 'refund' ||
          row.source === 'opening_balance'
        ? row.source
        : 'expense';
  return {
    id: row.id,
    financialAccountId: row.financialAccountId,
    amountMinor: asSafeInteger(row.originalAmountMinor),
    currency: row.originalCurrency,
    kind,
    reversed: row.reversed,
  };
}

export async function loadOwnerBusinessPnl(
  database: Pool,
  userId: string,
  businessId: string,
  fromOn: string,
  toOn: string,
  workspaceId?: string,
) {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const business = await requireOwnedBusiness(
    database,
    workspaceId,
    businessId,
  );
  if (!business) {
    return null;
  }
  const linked = await linkedAccountIds(database, workspaceId, business.id);
  const rows = await loadPostedBusinessRows(
    database,
    workspaceId,
    linked,
    fromOn,
    toOn,
    business.defaultCurrency,
  );
  return businessProfitAndLoss({
    businessCurrency: business.defaultCurrency,
    linkedAccountIds: linked,
    fromOn,
    toOn,
    rows,
  });
}

export async function loadOwnerBusinessExport(
  database: Pool,
  userId: string,
  workspaceId?: string,
): Promise<Record<string, unknown>> {
  workspaceId = await workspaceIdForActor(database, userId, workspaceId);
  const profiles = await database.query(
    `SELECT id, name, notes, "defaultCurrency", archived
     FROM "business_profile" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  const links = await database.query(
    `SELECT id, "businessId", "financialAccountId"
     FROM "business_account_link" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const clients = await database.query(
    `SELECT id, "businessId", name, "contactNote", archived
     FROM "business_client" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
    [workspaceId],
  );
  const invoices = await database.query(
    `SELECT id, "businessId", "clientId", "issuedOn", "dueOn", currency,
            "totalMinor", status, "linkedTransactionId"
     FROM "business_invoice" WHERE "workspaceId" = $1 ORDER BY "issuedOn"`,
    [workspaceId],
  );
  const lines = await database.query(
    `SELECT id, "invoiceId", description, "amountMinor"
     FROM "business_invoice_line" WHERE "workspaceId" = $1`,
    [workspaceId],
  );
  const mileage = await database.query(
    `SELECT id, "businessId", "tripOn", "distanceMetres", purpose, "clientId",
            "rateMinorPerKilometre", "linkedTransactionId"
     FROM "mileage_record" WHERE "workspaceId" = $1 ORDER BY "tripOn"`,
    [workspaceId],
  );
  const tables = await database.query(
    `SELECT id, jurisdiction, "yearOfAssessment", "effectiveOn", "sourceCitation",
            "personalReliefMinor", currency
     FROM "tax_rate_table" WHERE "workspaceId" = $1 ORDER BY "yearOfAssessment"`,
    [workspaceId],
  );
  const bands = await database.query(
    `SELECT id, "taxRateTableId", "thresholdMinor", "rateBps"
     FROM "tax_rate_band" WHERE "workspaceId" = $1 ORDER BY "thresholdMinor"`,
    [workspaceId],
  );
  return {
    businessProfiles: profiles.rows,
    businessAccountLinks: links.rows,
    businessClients: clients.rows,
    businessInvoices: invoices.rows.map((row) => ({
      ...row,
      issuedOn: asDateOnly(row.issuedOn as Date | string),
      dueOn: row.dueOn ? asDateOnly(row.dueOn as Date | string) : null,
    })),
    businessInvoiceLines: lines.rows,
    mileageRecords: mileage.rows.map((row) => ({
      ...row,
      tripOn: asDateOnly(row.tripOn as Date | string),
    })),
    taxRateTables: tables.rows.map((row) => ({
      ...row,
      effectiveOn: asDateOnly(row.effectiveOn as Date | string),
      bands: bands.rows.filter(
        (band: { taxRateTableId: string }) => band.taxRateTableId === row.id,
      ),
    })),
  };
}

export function registerBusinessRoutes(
  app: Hono,
  deps: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
  },
) {
  const { database, requireEnrolledSession } = deps;

  async function gate(
    c: { req: { raw: { headers: Headers }; method?: string } },
    write = false,
  ) {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result;
    }
    if (!database) {
      return {
        error: jsonError('unavailable', 'Persistence is unavailable', 503),
      };
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('unavailable', 'Persistence is unavailable', 503),
      write,
    );
    if ('error' in access) {
      return { error: access.error };
    }
    return { session: result.session, database, access: access.access };
  }

  app.get('/api/business/profiles', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const profiles = await result.database.query<{
      id: string;
      name: string;
      notes: string;
      defaultCurrency: string;
      archived: boolean;
    }>(
      `SELECT id, name, notes, "defaultCurrency", archived
       FROM "business_profile" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
      [result.access.workspaceId],
    );
    const links = await result.database.query<{
      businessId: string;
      financialAccountId: string;
    }>(
      `SELECT "businessId", "financialAccountId"
       FROM "business_account_link" WHERE "workspaceId" = $1`,
      [result.access.workspaceId],
    );
    return c.json({
      profiles: profiles.rows.map((profile) => ({
        ...profile,
        accountIds: links.rows
          .filter((link) => link.businessId === profile.id)
          .map((link) => link.financialAccountId),
      })),
    });
  });

  app.post('/api/business/profiles', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = profileCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Business details are invalid', 400);
    }
    const userId = result.session.user.id;
    const currency =
      parsed.data.defaultCurrency ??
      (await ownerCurrency(result.database, userId));
    if (!isCurrencyCode(currency)) {
      return jsonError('invalid', 'Business currency is invalid', 400);
    }
    const id = crypto.randomUUID();
    await result.database.query(
      `INSERT INTO "business_profile" (id, "userId", "workspaceId", name, notes, "defaultCurrency")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        userId,
        result.access.workspaceId,
        parsed.data.name,
        parsed.data.notes ?? '',
        currency,
      ],
    );
    await audit(
      result.database,
      userId,
      'business.profile.create',
      'business',
      id,
      result.access.workspaceId,
    );
    return c.json({
      id,
      name: parsed.data.name,
      defaultCurrency: currency,
      accountIds: [],
    });
  });

  app.post('/api/business/profiles/:id/accounts', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = accountLinkSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Account link is invalid', 400);
    }
    const userId = result.session.user.id;
    const business = await requireOwnedBusiness(
      result.database,
      result.access.workspaceId,
      c.req.param('id'),
    );
    if (!business) {
      return jsonError('not_found', 'Business not found', 404);
    }
    const account = await result.database.query<{
      id: string;
      kind: string;
    }>(
      `SELECT id, kind FROM "financial_account" WHERE id = $1 AND "workspaceId" = $2`,
      [parsed.data.financialAccountId, result.access.workspaceId],
    );
    const row = account.rows[0];
    if (!row || (row.kind !== 'cash' && row.kind !== 'bank')) {
      return jsonError('invalid', 'Linked account must be cash or bank', 400);
    }
    const existing = await result.database.query(
      `SELECT id FROM "business_account_link" WHERE "financialAccountId" = $1`,
      [row.id],
    );
    if (existing.rows[0]) {
      return jsonError(
        'invalid',
        'Account is already linked to a business',
        400,
      );
    }
    const id = crypto.randomUUID();
    await result.database.query(
      `INSERT INTO "business_account_link" (id, "userId", "workspaceId", "businessId", "financialAccountId")
       VALUES ($1, $2, $3, $4, $5)`,
      [id, userId, result.access.workspaceId, business.id, row.id],
    );
    await audit(
      result.database,
      userId,
      'business.account.link',
      'business',
      business.id,
      result.access.workspaceId,
    );
    return c.json({ id, businessId: business.id, financialAccountId: row.id });
  });

  app.get('/api/business/clients', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const businessId = c.req.query('businessId');
    const rows = await result.database.query(
      businessId
        ? `SELECT id, "businessId", name, "contactNote", archived
           FROM "business_client" WHERE "workspaceId" = $1 AND "businessId" = $2
           ORDER BY "createdAt"`
        : `SELECT id, "businessId", name, "contactNote", archived
           FROM "business_client" WHERE "workspaceId" = $1 ORDER BY "createdAt"`,
      businessId
        ? [result.access.workspaceId, businessId]
        : [result.access.workspaceId],
    );
    return c.json({ clients: rows.rows });
  });

  app.post('/api/business/clients', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = clientCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Client details are invalid', 400);
    }
    const userId = result.session.user.id;
    const business = await requireOwnedBusiness(
      result.database,
      result.access.workspaceId,
      parsed.data.businessId,
    );
    if (!business) {
      return jsonError('not_found', 'Business not found', 404);
    }
    const id = crypto.randomUUID();
    await result.database.query(
      `INSERT INTO "business_client" (id, "userId", "workspaceId", "businessId", name, "contactNote")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        userId,
        result.access.workspaceId,
        business.id,
        parsed.data.name,
        parsed.data.contactNote ?? '',
      ],
    );
    await audit(
      result.database,
      userId,
      'business.client.create',
      'client',
      id,
      result.access.workspaceId,
    );
    return c.json({
      id,
      businessId: business.id,
      name: parsed.data.name,
    });
  });

  app.get('/api/business/invoices', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const businessId = c.req.query('businessId');
    const invoices = await result.database.query<{
      id: string;
      businessId: string;
      clientId: string;
      issuedOn: Date | string;
      dueOn: Date | string | null;
      currency: string;
      totalMinor: string | number;
      status: string;
      linkedTransactionId: string | null;
      reversed: boolean | null;
    }>(
      `SELECT i.id, i."businessId", i."clientId", i."issuedOn", i."dueOn", i.currency,
              i."totalMinor", i.status, i."linkedTransactionId", t.reversed
       FROM "business_invoice" i
       LEFT JOIN "ledger_transaction" t ON t.id = i."linkedTransactionId"
       WHERE i."workspaceId" = $1 ${businessId ? 'AND i."businessId" = $2' : ''}
       ORDER BY i."issuedOn", i."createdAt"`,
      businessId
        ? [result.access.workspaceId, businessId]
        : [result.access.workspaceId],
    );
    const lines = await result.database.query<{
      invoiceId: string;
      description: string;
      amountMinor: string | number;
    }>(
      `SELECT "invoiceId", description, "amountMinor"
       FROM "business_invoice_line" WHERE "workspaceId" = $1`,
      [result.access.workspaceId],
    );
    return c.json({
      invoices: invoices.rows.map((invoice) => ({
        id: invoice.id,
        businessId: invoice.businessId,
        clientId: invoice.clientId,
        issuedOn: asDateOnly(invoice.issuedOn),
        dueOn: invoice.dueOn ? asDateOnly(invoice.dueOn) : null,
        currency: invoice.currency,
        totalMinor: asSafeInteger(invoice.totalMinor),
        status: derivedInvoiceStatus(invoice.status, invoice.reversed),
        linkedTransactionId: invoice.linkedTransactionId,
        lines: lines.rows
          .filter((line) => line.invoiceId === invoice.id)
          .map((line) => ({
            description: line.description,
            amountMinor: asSafeInteger(line.amountMinor),
          })),
      })),
    });
  });

  app.post('/api/business/invoices', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = invoiceCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Invoice details are invalid', 400);
    }
    const userId = result.session.user.id;
    const business = await requireOwnedBusiness(
      result.database,
      result.access.workspaceId,
      parsed.data.businessId,
    );
    if (!business) {
      return jsonError('not_found', 'Business not found', 404);
    }
    const client = await result.database.query(
      `SELECT id FROM "business_client"
       WHERE id = $1 AND "workspaceId" = $2 AND "businessId" = $3`,
      [parsed.data.clientId, result.access.workspaceId, business.id],
    );
    if (!client.rows[0]) {
      return jsonError('not_found', 'Client not found', 404);
    }
    let totalMinor: number;
    try {
      totalMinor = invoiceTotalMinor(parsed.data.lines);
    } catch {
      return jsonError('invalid', 'Invoice lines are invalid', 400);
    }
    const currency = parsed.data.currency ?? business.defaultCurrency;
    const id = crypto.randomUUID();
    await result.database.query(
      `INSERT INTO "business_invoice"
        (id, "userId", "workspaceId", "businessId", "clientId", "issuedOn", "dueOn", currency, "totalMinor", status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft')`,
      [
        id,
        userId,
        result.access.workspaceId,
        business.id,
        parsed.data.clientId,
        parsed.data.issuedOn,
        parsed.data.dueOn ?? null,
        currency,
        totalMinor,
      ],
    );
    for (const line of parsed.data.lines) {
      await result.database.query(
        `INSERT INTO "business_invoice_line" (id, "userId", "workspaceId", "invoiceId", description, "amountMinor")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          userId,
          result.access.workspaceId,
          id,
          line.description,
          line.amountMinor,
        ],
      );
    }
    await audit(
      result.database,
      userId,
      'business.invoice.create',
      'invoice',
      id,
      result.access.workspaceId,
    );
    return c.json({
      id,
      status: 'draft',
      totalMinor,
      currency,
    });
  });

  app.post('/api/business/invoices/:id/send', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const userId = result.session.user.id;
    const invoice = await result.database.query<{ status: string }>(
      `SELECT status FROM "business_invoice" WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), result.access.workspaceId],
    );
    if (!invoice.rows[0]) {
      return jsonError('not_found', 'Invoice not found', 404);
    }
    if (invoice.rows[0].status !== 'draft') {
      return jsonError('invalid', 'Only a draft invoice can be sent', 400);
    }
    await result.database.query(
      `UPDATE "business_invoice" SET status = 'sent' WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), result.access.workspaceId],
    );
    await audit(
      result.database,
      userId,
      'business.invoice.send',
      'invoice',
      c.req.param('id'),
      result.access.workspaceId,
    );
    return c.json({ id: c.req.param('id'), status: 'sent' });
  });

  app.post('/api/business/invoices/:id/void', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const userId = result.session.user.id;
    const invoice = await result.database.query<{ status: string }>(
      `SELECT status FROM "business_invoice" WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), result.access.workspaceId],
    );
    if (!invoice.rows[0]) {
      return jsonError('not_found', 'Invoice not found', 404);
    }
    if (invoice.rows[0].status === 'paid') {
      return jsonError('invalid', 'A paid invoice cannot be voided', 400);
    }
    await result.database.query(
      `UPDATE "business_invoice" SET status = 'void' WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), result.access.workspaceId],
    );
    await audit(
      result.database,
      userId,
      'business.invoice.void',
      'invoice',
      c.req.param('id'),
      result.access.workspaceId,
    );
    return c.json({ id: c.req.param('id'), status: 'void' });
  });

  app.post('/api/business/invoices/:id/link', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = linkSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Payment link is invalid', 400);
    }
    const userId = result.session.user.id;
    const invoice = await result.database.query<{
      id: string;
      businessId: string;
      currency: string;
      totalMinor: string | number;
      status: string;
      linkedTransactionId: string | null;
      reversed: boolean | null;
    }>(
      `SELECT i.id, i."businessId", i.currency, i."totalMinor", i.status,
              i."linkedTransactionId", t.reversed
       FROM "business_invoice" i
       LEFT JOIN "ledger_transaction" t ON t.id = i."linkedTransactionId"
       WHERE i.id = $1 AND i."workspaceId" = $2`,
      [c.req.param('id'), result.access.workspaceId],
    );
    const row = invoice.rows[0];
    if (!row) {
      return jsonError('not_found', 'Invoice not found', 404);
    }
    const status = derivedInvoiceStatus(row.status, row.reversed);
    if (status !== 'sent') {
      return jsonError('invalid', 'Only a sent invoice can be paid', 400);
    }
    const posted = await loadPostedTransaction(
      result.database,
      result.access.workspaceId,
      parsed.data.transactionId,
    );
    if (!posted) {
      return jsonError('not_found', 'Transaction not found', 404);
    }
    const linked = await linkedAccountIds(
      result.database,
      result.access.workspaceId,
      row.businessId,
    );
    if (!linked.includes(posted.financialAccountId)) {
      return jsonError(
        'invalid',
        'Payment must post to a linked business account',
        400,
      );
    }
    if (
      !invoicePaymentMatches({
        invoiceTotalMinor: asSafeInteger(row.totalMinor),
        invoiceCurrency: row.currency,
        postedAmountMinor: posted.amountMinor,
        postedCurrency: posted.currency,
        postedKind: posted.kind,
        reversed: posted.reversed,
      })
    ) {
      return jsonError(
        'invalid',
        'Payment must be a posted income row matching the invoice total',
        400,
      );
    }
    await result.database.query(
      `UPDATE "business_invoice"
       SET status = 'paid', "linkedTransactionId" = $1
       WHERE id = $2 AND "workspaceId" = $3`,
      [posted.id, row.id, result.access.workspaceId],
    );
    await audit(
      result.database,
      userId,
      'business.invoice.link',
      'invoice',
      row.id,
      result.access.workspaceId,
    );
    return c.json({ id: row.id, status: 'paid' });
  });

  app.get('/api/business/mileage', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const businessId = c.req.query('businessId');
    const rows = await result.database.query<{
      id: string;
      businessId: string;
      tripOn: Date | string;
      distanceMetres: string | number;
      purpose: string;
      clientId: string | null;
      rateMinorPerKilometre: string | number | null;
      linkedTransactionId: string | null;
    }>(
      `SELECT id, "businessId", "tripOn", "distanceMetres", purpose, "clientId",
              "rateMinorPerKilometre", "linkedTransactionId"
       FROM "mileage_record"
       WHERE "workspaceId" = $1 ${businessId ? 'AND "businessId" = $2' : ''}
       ORDER BY "tripOn"`,
      businessId
        ? [result.access.workspaceId, businessId]
        : [result.access.workspaceId],
    );
    return c.json({
      mileage: rows.rows.map((row) => {
        const distanceMetres = asSafeInteger(row.distanceMetres);
        const rate =
          row.rateMinorPerKilometre === null
            ? null
            : asSafeInteger(row.rateMinorPerKilometre);
        let estimateMinor: number | null = null;
        if (rate !== null) {
          try {
            estimateMinor = estimateMileageMinor(distanceMetres, rate);
          } catch {
            estimateMinor = null;
          }
        }
        return {
          id: row.id,
          businessId: row.businessId,
          tripOn: asDateOnly(row.tripOn),
          distanceMetres,
          purpose: row.purpose,
          clientId: row.clientId,
          rateMinorPerKilometre: rate,
          estimateMinor,
          linkedTransactionId: row.linkedTransactionId,
        };
      }),
    });
  });

  app.post('/api/business/mileage', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = mileageCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Mileage details are invalid', 400);
    }
    const userId = result.session.user.id;
    const business = await requireOwnedBusiness(
      result.database,
      result.access.workspaceId,
      parsed.data.businessId,
    );
    if (!business) {
      return jsonError('not_found', 'Business not found', 404);
    }
    let distanceMetres: number;
    try {
      distanceMetres = parseKilometresToMetres(parsed.data.kilometres);
      if (parsed.data.rateMinorPerKilometre) {
        estimateMileageMinor(distanceMetres, parsed.data.rateMinorPerKilometre);
      }
    } catch {
      return jsonError('invalid', 'Mileage distance or rate is invalid', 400);
    }
    const id = crypto.randomUUID();
    await result.database.query(
      `INSERT INTO "mileage_record"
        (id, "userId", "workspaceId", "businessId", "tripOn", "distanceMetres", purpose, "clientId", "rateMinorPerKilometre")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        userId,
        result.access.workspaceId,
        business.id,
        parsed.data.tripOn,
        distanceMetres,
        parsed.data.purpose,
        parsed.data.clientId ?? null,
        parsed.data.rateMinorPerKilometre ?? null,
      ],
    );
    await audit(
      result.database,
      userId,
      'business.mileage.create',
      'mileage',
      id,
      result.access.workspaceId,
    );
    return c.json({ id, distanceMetres });
  });

  app.post('/api/business/mileage/:id/link', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = linkSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Reimbursement link is invalid', 400);
    }
    const userId = result.session.user.id;
    const mileage = await result.database.query<{
      id: string;
      businessId: string;
    }>(
      `SELECT id, "businessId" FROM "mileage_record" WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), result.access.workspaceId],
    );
    if (!mileage.rows[0]) {
      return jsonError('not_found', 'Mileage record not found', 404);
    }
    const posted = await loadPostedTransaction(
      result.database,
      result.access.workspaceId,
      parsed.data.transactionId,
    );
    if (
      !posted ||
      posted.reversed ||
      posted.kind !== 'income' ||
      !(
        await linkedAccountIds(
          result.database,
          result.access.workspaceId,
          mileage.rows[0].businessId,
        )
      ).includes(posted.financialAccountId)
    ) {
      return jsonError(
        'invalid',
        'Reimbursement must be a posted income row on a linked business account',
        400,
      );
    }
    await result.database.query(
      `UPDATE "mileage_record" SET "linkedTransactionId" = $1
       WHERE id = $2 AND "workspaceId" = $3`,
      [posted.id, mileage.rows[0].id, result.access.workspaceId],
    );
    await audit(
      result.database,
      userId,
      'business.mileage.link',
      'mileage',
      mileage.rows[0].id,
      result.access.workspaceId,
    );
    return c.json({ id: mileage.rows[0].id, linkedTransactionId: posted.id });
  });

  app.get('/api/business/pnl', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const businessId = c.req.query('businessId');
    const fromOn = c.req.query('fromOn');
    const toOn = c.req.query('toOn');
    if (!businessId || !fromOn || !toOn) {
      return jsonError('invalid', 'Business and date range are required', 400);
    }
    const pnl = await loadOwnerBusinessPnl(
      result.database,
      result.session.user.id,
      businessId,
      fromOn,
      toOn,
      result.access.workspaceId,
    );
    if (!pnl) {
      return jsonError('not_found', 'Business not found', 404);
    }
    return c.json(pnl);
  });

  app.get('/api/business/cash', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const businessId = c.req.query('businessId');
    if (!businessId) {
      return jsonError('invalid', 'Business is required', 400);
    }
    const business = await requireOwnedBusiness(
      result.database,
      result.access.workspaceId,
      businessId,
    );
    if (!business) {
      return jsonError('not_found', 'Business not found', 404);
    }
    const linked = await linkedAccountIds(
      result.database,
      result.access.workspaceId,
      business.id,
    );
    let postedCashMinor = 0;
    for (const accountId of linked) {
      postedCashMinor += await accountBalanceMinor(
        result.database,
        result.access.workspaceId,
        accountId,
      );
    }
    const invoices = await result.database.query<{
      totalMinor: string | number;
      status: string;
      reversed: boolean | null;
    }>(
      `SELECT i."totalMinor", i.status, t.reversed
       FROM "business_invoice" i
       LEFT JOIN "ledger_transaction" t ON t.id = i."linkedTransactionId"
       WHERE i."workspaceId" = $1 AND i."businessId" = $2`,
      [result.access.workspaceId, business.id],
    );
    const unpaidInvoiceMinor = invoices.rows
      .filter(
        (invoice) =>
          derivedInvoiceStatus(invoice.status, invoice.reversed) === 'sent',
      )
      .reduce((sum, invoice) => sum + asSafeInteger(invoice.totalMinor), 0);
    return c.json({
      postedCashMinor,
      unpaidInvoiceMinor,
      currency: business.defaultCurrency,
    });
  });

  app.post('/api/business/tax-tables', async (c) => {
    const result = await gate(c, true);
    if ('error' in result) {
      return result.error;
    }
    const parsed = taxTableCreateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return jsonError('invalid', 'Tax table details are invalid', 400);
    }
    try {
      yearOfAssessmentRange(parsed.data.yearOfAssessment);
    } catch {
      return jsonError('invalid', 'Year of assessment is invalid', 400);
    }
    const userId = result.session.user.id;
    const currency =
      parsed.data.currency ?? (await ownerCurrency(result.database, userId));
    const id = crypto.randomUUID();
    try {
      await result.database.query(
        `INSERT INTO "tax_rate_table"
          (id, "userId", "workspaceId", jurisdiction, "yearOfAssessment", "effectiveOn",
           "sourceCitation", "personalReliefMinor", currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          userId,
          result.access.workspaceId,
          parsed.data.jurisdiction,
          parsed.data.yearOfAssessment,
          parsed.data.effectiveOn,
          parsed.data.sourceCitation,
          parsed.data.personalReliefMinor,
          currency,
        ],
      );
    } catch {
      return jsonError(
        'invalid',
        'A tax table already exists for that year',
        400,
      );
    }
    for (const band of parsed.data.bands) {
      await result.database.query(
        `INSERT INTO "tax_rate_band" (id, "userId", "workspaceId", "taxRateTableId", "thresholdMinor", "rateBps")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          userId,
          result.access.workspaceId,
          id,
          band.thresholdMinor,
          band.rateBps,
        ],
      );
    }
    await audit(
      result.database,
      userId,
      'business.tax_table.create',
      'tax_table',
      id,
      result.access.workspaceId,
    );
    return c.json({ id, yearOfAssessment: parsed.data.yearOfAssessment });
  });

  app.get('/api/business/tax-estimate', async (c) => {
    const result = await gate(c);
    if ('error' in result) {
      return result.error;
    }
    const businessId = c.req.query('businessId');
    const yearOfAssessment = c.req.query('yearOfAssessment');
    if (!businessId || !yearOfAssessment) {
      return jsonError(
        'invalid',
        'Business and year of assessment are required',
        400,
      );
    }
    let range: { fromOn: string; toOn: string };
    try {
      range = yearOfAssessmentRange(yearOfAssessment);
    } catch {
      return jsonError('invalid', 'Year of assessment is invalid', 400);
    }
    const business = await requireOwnedBusiness(
      result.database,
      result.access.workspaceId,
      businessId,
    );
    if (!business) {
      return jsonError('not_found', 'Business not found', 404);
    }
    const table = await result.database.query<{
      id: string;
      personalReliefMinor: string | number;
      sourceCitation: string;
    }>(
      `SELECT id, "personalReliefMinor", "sourceCitation"
       FROM "tax_rate_table"
       WHERE "workspaceId" = $1 AND "yearOfAssessment" = $2`,
      [result.access.workspaceId, yearOfAssessment],
    );
    const linked = await linkedAccountIds(
      result.database,
      result.access.workspaceId,
      business.id,
    );
    const pnl = businessProfitAndLoss({
      businessCurrency: business.defaultCurrency,
      linkedAccountIds: linked,
      fromOn: range.fromOn,
      toOn: range.toOn,
      rows: await loadPostedBusinessRows(
        result.database,
        result.access.workspaceId,
        linked,
        range.fromOn,
        range.toOn,
        business.defaultCurrency,
      ),
    });
    if (!table.rows[0]) {
      return c.json({
        status: 'unavailable',
        label: 'estimate',
        profitMinor: pnl.profitMinor,
      });
    }
    const bands = await result.database.query<{
      thresholdMinor: string | number;
      rateBps: string | number;
    }>(
      `SELECT "thresholdMinor", "rateBps" FROM "tax_rate_band"
       WHERE "taxRateTableId" = $1 AND "workspaceId" = $2
       ORDER BY "thresholdMinor"`,
      [table.rows[0].id, result.access.workspaceId],
    );
    const estimate = estimateTax({
      profitMinor: Math.max(0, pnl.profitMinor),
      table: {
        personalReliefMinor: asSafeInteger(table.rows[0].personalReliefMinor),
        bands: bands.rows.map((band) => ({
          thresholdMinor: asSafeInteger(band.thresholdMinor),
          rateBps: asSafeInteger(band.rateBps),
        })),
      },
    });
    return c.json({
      ...estimate,
      profitMinor: pnl.profitMinor,
      sourceCitation: table.rows[0].sourceCitation,
    });
  });
}
