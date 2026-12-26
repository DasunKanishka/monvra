import {
  compareReportRanges,
  convertReportAmount,
  currentMonthRange,
  dailyExpenseHeatmap,
  includeInIncomeExpenseReport,
  incomeExpenseTotals,
  matchesReportFilter,
  previousEqualLengthRange,
  spendByCategory,
  type ReportFilter,
  type ReportFxSnapshot,
  type ReportKind,
  type ReportLine,
} from '@monvra/domain';
import { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import { logInfo } from './log.js';
import {
  loadReportDownload,
  validateReportDownloadRange,
} from './report-downloads.js';
import { asDateOnly } from './fx.js';
import { loadOwnerBudgetPeriodReport } from './budgeting.js';
import { loadOwnerCashFlow } from './planning.js';
import { loadOwnerHoldings, loadOwnerReturns } from './investments.js';
import { loadOwnerBusinessPnl } from './business.js';
import {
  requireWorkspaceAccess,
  workspaceIdForActor,
} from './workspace-access.js';

type SessionGate = (
  headers: Headers,
) => Promise<{ error: Response } | { session: { user: { id: string } } }>;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Money exceeds safe integer range');
  }
  return parsed;
}

function kindFromSource(source: string, transferId: string | null): ReportKind {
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
    todayOn: new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()),
  };
}

function snapshotFromRow(row: {
  fxBaseCurrency: string | null;
  fxQuoteCurrency: string | null;
  fxNumerator: string | number | null;
  fxDenominator: string | number | null;
}): ReportFxSnapshot | null {
  if (
    !row.fxBaseCurrency ||
    !row.fxQuoteCurrency ||
    row.fxNumerator === null ||
    row.fxDenominator === null
  ) {
    return null;
  }
  return {
    baseCurrency: row.fxBaseCurrency,
    quoteCurrency: row.fxQuoteCurrency,
    numerator: asSafeInteger(row.fxNumerator),
    denominator: asSafeInteger(row.fxDenominator),
  };
}

export async function loadConvertedReportLines(
  database: Pool,
  userId: string,
  reportCurrency: string,
  workspaceId?: string,
): Promise<{
  lines: ReportLine[];
  unconverted: Array<
    ReportLine & {
      transactionId: string;
      currency: string;
    }
  >;
}> {
  const scopedWorkspaceId = await workspaceIdForActor(
    database,
    userId,
    workspaceId,
  );
  const transactions = await database.query<{
    id: string;
    date: Date | string;
    source: string;
    financialAccountId: string;
    originalAmountMinor: string | number;
    originalCurrency: string;
    categoryId: string | null;
    transferId: string | null;
    reversed: boolean;
    excludedFromReport: boolean;
    fxBaseCurrency: string | null;
    fxQuoteCurrency: string | null;
    fxNumerator: string | number | null;
    fxDenominator: string | number | null;
  }>(
    `SELECT t.id, j.date, j.source, t."financialAccountId", t."originalAmountMinor",
            t."originalCurrency", t."categoryId", t."transferId", t.reversed,
            t."excludedFromReport", j."fxBaseCurrency", j."fxQuoteCurrency",
            j."fxNumerator", j."fxDenominator"
     FROM "ledger_transaction" t
     INNER JOIN "journal_entry" j ON j.id = t."journalId"
     WHERE t."workspaceId" = $1`,
    [scopedWorkspaceId],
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
    [scopedWorkspaceId],
  );
  const tags = await database.query<{
    transactionId: string;
    tagId: string;
  }>(
    `SELECT tt."transactionId", tt."tagId"
     FROM "transaction_tag" tt
     INNER JOIN "ledger_transaction" t ON t.id = tt."transactionId"
     WHERE t."workspaceId" = $1`,
    [scopedWorkspaceId],
  );

  const lines: ReportLine[] = [];
  const unconverted: Array<
    ReportLine & {
      transactionId: string;
      currency: string;
    }
  > = [];

  for (const row of transactions.rows) {
    const snapshot = snapshotFromRow(row);
    const amountMinor = asSafeInteger(row.originalAmountMinor);
    const converted = convertReportAmount({
      amountMinor,
      currency: row.originalCurrency,
      reportCurrency,
      snapshot,
    });
    if (converted.status === 'unconverted') {
      unconverted.push({
        transactionId: row.id,
        kind: kindFromSource(row.source, row.transferId),
        postedOn: asDateOnly(row.date),
        amountMinor,
        currency: row.originalCurrency,
        accountId: row.financialAccountId,
        categoryId: row.categoryId,
        tagIds: tags.rows
          .filter((tag) => tag.transactionId === row.id)
          .map((tag) => tag.tagId),
        splits: [],
        reversed: row.reversed,
        excludedFromReport: row.excludedFromReport,
      });
      continue;
    }
    const rowSplits = splits.rows
      .filter((split) => split.transactionId === row.id)
      .flatMap((split) => {
        const splitConverted = convertReportAmount({
          amountMinor: asSafeInteger(split.amountMinor),
          currency: row.originalCurrency,
          reportCurrency,
          snapshot,
        });
        if (splitConverted.status !== 'converted') {
          return [];
        }
        return [
          {
            categoryId: split.categoryId,
            amountMinor: splitConverted.amountMinor,
          },
        ];
      });
    lines.push({
      kind: kindFromSource(row.source, row.transferId),
      postedOn: asDateOnly(row.date),
      amountMinor: converted.amountMinor,
      accountId: row.financialAccountId,
      categoryId: row.categoryId,
      tagIds: tags.rows
        .filter((tag) => tag.transactionId === row.id)
        .map((tag) => tag.tagId),
      splits: rowSplits,
      reversed: row.reversed,
      excludedFromReport: row.excludedFromReport,
    });
  }

  return { lines, unconverted };
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function overviewCsv(report: {
  currency: string;
  fromOn: string;
  toOn: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  uncategorisedMinor: number;
  categories: Array<{ categoryId: string; spentMinor: number }>;
  heatmap: Array<{ on: string; expenseMinor: number }>;
  unconverted: Array<{ amountMinor: number; currency: string }>;
}): string {
  const rows = [
    ['field', 'value'],
    ['currency', report.currency],
    ['fromOn', report.fromOn],
    ['toOn', report.toOn],
    ['incomeMinor', String(report.incomeMinor)],
    ['expenseMinor', String(report.expenseMinor)],
    ['netMinor', String(report.netMinor)],
    ['uncategorisedMinor', String(report.uncategorisedMinor)],
    ...report.categories.map((row) => [
      `category:${row.categoryId}`,
      String(row.spentMinor),
    ]),
    ...report.heatmap.map((cell) => [
      `heatmap:${cell.on}`,
      String(cell.expenseMinor),
    ]),
    ...report.unconverted.map((row) => [
      `unconverted:${row.currency}`,
      String(row.amountMinor),
    ]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}

function parseFilter(
  query: Record<string, string | undefined>,
  todayOn: string,
): ReportFilter | { error: Response } {
  const defaults = currentMonthRange(todayOn);
  const fromOn = query.fromOn ?? defaults.fromOn;
  const toOn = query.toOn ?? defaults.toOn;
  if (!datePattern.test(fromOn) || !datePattern.test(toOn) || fromOn > toOn) {
    return {
      error: jsonError('invalid_request', 'Date range is invalid', 400),
    };
  }
  return {
    fromOn,
    toOn,
    accountId: query.accountId || null,
    categoryId: query.categoryId || null,
    tagId: query.tagId || null,
  };
}

export async function buildOverviewReport(
  database: Pool,
  userId: string,
  query: Record<string, string | undefined>,
  workspaceId?: string,
) {
  const prefs = await ownerPrefs(database, userId);
  const filter = parseFilter(query, prefs.todayOn);
  if ('error' in filter) {
    return filter;
  }
  const loaded = await loadConvertedReportLines(
    database,
    userId,
    prefs.currency,
    workspaceId,
  );
  const totals = incomeExpenseTotals(loaded.lines, filter);
  const categories = spendByCategory(loaded.lines, filter);
  const heatmap = dailyExpenseHeatmap(loaded.lines, filter);
  const previous = previousEqualLengthRange(filter);
  const previousTotals = incomeExpenseTotals(loaded.lines, {
    ...filter,
    fromOn: previous.fromOn,
    toOn: previous.toOn,
  });
  const comparison = {
    ...compareReportRanges({
      currentMinor: totals.expenseMinor,
      previousMinor: previousTotals.expenseMinor,
    }),
    previousFromOn: previous.fromOn,
    previousToOn: previous.toOn,
  };
  const unconverted = loaded.unconverted
    .filter(
      (row) =>
        includeInIncomeExpenseReport(row) && matchesReportFilter(row, filter),
    )
    .map((row) => ({
      transactionId: row.transactionId,
      amountMinor: row.amountMinor,
      currency: row.currency,
    }));
  const included = loaded.lines.some(
    (line) =>
      line.postedOn >= filter.fromOn &&
      line.postedOn <= filter.toOn &&
      !line.reversed &&
      !line.excludedFromReport,
  );

  return {
    currency: prefs.currency,
    fromOn: filter.fromOn,
    toOn: filter.toOn,
    accountId: filter.accountId ?? null,
    categoryId: filter.categoryId ?? null,
    tagId: filter.tagId ?? null,
    incomeMinor: totals.incomeMinor,
    expenseMinor: totals.expenseMinor,
    netMinor: totals.netMinor,
    categories: categories.categories,
    uncategorisedMinor: categories.uncategorisedMinor,
    heatmap,
    comparison,
    unconverted,
    empty: !included && unconverted.length === 0,
  };
}

export function registerReportingRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
    individualOnly?: boolean;
  },
): void {
  const { database, requireEnrolledSession } = options;

  if (!options.individualOnly) {
    const individual = new Hono();
    registerReportingRoutes(individual, { ...options, individualOnly: true });

    app.get('/api/reports/dashboard', async (c) => {
      const gated = await gate(c);
      if ('error' in gated) return gated.error;

      const incoming = new URL(c.req.url);
      const names = [
        'overview',
        'budget',
        'cash',
        'investments',
        'business',
      ] as const;
      const entries = await Promise.all(
        names.map(async (name) => {
          const url = new URL(`/api/reports/${name}`, incoming.origin);
          url.search = incoming.search;
          const response = await individual.request(url.toString(), {
            headers: c.req.raw.headers,
          });
          const body = response.headers
            .get('content-type')
            ?.includes('application/json')
            ? ((await response.json()) as unknown)
            : { error: 'report_unavailable' };
          return [name, { status: response.status, body }] as const;
        }),
      );
      const reports = Object.fromEntries(entries);
      if (reports.overview!.status !== 200) {
        return c.json(reports.overview!.body, reports.overview!.status as 400);
      }
      return c.json(reports);
    });
  }

  async function gate(c: { req: { raw: { headers: Headers } } }) {
    const result = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in result) {
      return result;
    }
    if (!database) {
      return {
        error: jsonError('not_found', 'Reports are unavailable', 404),
      };
    }
    const access = await requireWorkspaceAccess(
      database,
      c.req.raw.headers,
      result.session.user.id,
      jsonError('not_found', 'Reports are unavailable', 404),
    );
    if ('error' in access) {
      return access;
    }
    return { session: result.session, database, access: access.access };
  }

  app.get('/api/reports/overview', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const report = await buildOverviewReport(
      gated.database,
      gated.session.user.id,
      {
        fromOn: c.req.query('fromOn'),
        toOn: c.req.query('toOn'),
        accountId: c.req.query('accountId'),
        categoryId: c.req.query('categoryId'),
        tagId: c.req.query('tagId'),
      },
      gated.access.workspaceId,
    );
    if ('error' in report) {
      return report.error;
    }
    return c.json(report);
  });

  app.get('/api/reports/download.json', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const report = await buildOverviewReport(
      gated.database,
      gated.session.user.id,
      {
        fromOn: c.req.query('fromOn'),
        toOn: c.req.query('toOn'),
        accountId: c.req.query('accountId'),
        categoryId: c.req.query('categoryId'),
        tagId: c.req.query('tagId'),
      },
      gated.access.workspaceId,
    );
    if ('error' in report) {
      return report.error;
    }
    return c.json(report);
  });

  app.get('/api/reports/download.csv', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const report = await buildOverviewReport(
      gated.database,
      gated.session.user.id,
      {
        fromOn: c.req.query('fromOn'),
        toOn: c.req.query('toOn'),
        accountId: c.req.query('accountId'),
        categoryId: c.req.query('categoryId'),
        tagId: c.req.query('tagId'),
      },
      gated.access.workspaceId,
    );
    if ('error' in report) {
      return report.error;
    }
    return c.body(overviewCsv(report), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="monvra-report.csv"',
    });
  });

  for (const format of ['pdf', 'xlsx'] as const) {
    app.get(`/api/reports/download.${format}`, async (c) => {
      const started = Date.now();
      const finish = (response: Response, outcome: string): Response => {
        const headers = new Headers(response.headers);
        headers.set('cache-control', 'no-store');
        logInfo('report download', {
          format,
          outcome,
          durationMs: Date.now() - started,
        });
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      };
      const fail = (code: string, message: string, status: number) =>
        finish(jsonError(code, message, status), 'error');

      try {
        const gated = await gate(c);
        if ('error' in gated) return finish(gated.error, 'error');

        const parsed = z
          .object({
            fromOn: z.string().optional(),
            toOn: z.string().optional(),
            accountId: z.string().optional(),
            categoryId: z.string().optional(),
            tagId: z.string().optional(),
          })
          .safeParse({
            fromOn: c.req.query('fromOn'),
            toOn: c.req.query('toOn'),
            accountId: c.req.query('accountId'),
            categoryId: c.req.query('categoryId'),
            tagId: c.req.query('tagId'),
          });
        if (!parsed.success) {
          return fail('invalid_request', 'Report filters are invalid', 400);
        }
        const prefs = await ownerPrefs(gated.database, gated.session.user.id);
        const defaults = currentMonthRange(prefs.todayOn);
        const fromOn = parsed.data.fromOn ?? defaults.fromOn;
        const toOn = parsed.data.toOn ?? defaults.toOn;
        const invalid = validateReportDownloadRange(fromOn, toOn);
        if (invalid) return fail('invalid_request', invalid, 400);

        const report = await buildOverviewReport(
          gated.database,
          gated.session.user.id,
          { ...parsed.data, fromOn, toOn },
          gated.access.workspaceId,
        );
        if ('error' in report) return finish(report.error, 'error');
        const model = await loadReportDownload(
          gated.database,
          gated.session.user.id,
          gated.access.workspaceId,
          report,
        );
        let file: Buffer;
        if (format === 'pdf') {
          const pdf = await import('./report-pdf.js');
          try {
            file = await pdf.generateReportPdf(model);
          } catch (error) {
            if (error instanceof pdf.UnsupportedReportCharactersError) {
              return fail('unsupported_characters', error.message, 422);
            }
            throw error;
          }
        } else {
          const xlsx = await import('./report-xlsx.js');
          file = await xlsx.generateReportXlsx(model);
        }
        return finish(
          new Response(new Uint8Array(file), {
            status: 200,
            headers: {
              'content-type':
                format === 'pdf'
                  ? 'application/pdf'
                  : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'content-disposition': `attachment; filename="monvra-report-${report.fromOn}-to-${report.toOn}.${format}"`,
              'content-length': String(file.length),
            },
          }),
          'success',
        );
      } catch {
        return fail(
          'download_failed',
          'Could not generate the report. Try again.',
          500,
        );
      }
    });
  }

  app.get('/api/reports/budget', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    return c.json(
      await loadOwnerBudgetPeriodReport(
        gated.database,
        gated.session.user.id,
        c.req.query('periodId'),
        gated.access.workspaceId,
      ),
    );
  });

  app.get('/api/reports/cash', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const cashFlow = await loadOwnerCashFlow(
      gated.database,
      gated.session.user.id,
      undefined,
      gated.access.workspaceId,
    );
    return c.json({
      postedCashAndBank: cashFlow.postedCashAndBank,
      projectedCash: {
        startingSpendableMinor: cashFlow.startingSpendableMinor,
        months: cashFlow.months,
      },
      unconverted: cashFlow.unconverted,
    });
  });

  app.get('/api/reports/investments', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const portfolioId = c.req.query('portfolioId');
    if (!portfolioId) {
      return c.json({ status: 'unavailable' });
    }
    const holdings = await loadOwnerHoldings(
      gated.database,
      gated.session.user.id,
      portfolioId,
      undefined,
      gated.access.workspaceId,
    );
    const returns = await loadOwnerReturns(
      gated.database,
      gated.session.user.id,
      portfolioId,
      gated.access.workspaceId,
    );
    if (!holdings || !returns) {
      return c.json({ status: 'unavailable' });
    }
    return c.json({
      status: 'available',
      allocation: holdings.allocation,
      holdings: holdings.holdings,
      twr: returns.twr,
      mwr: returns.mwr,
      marketValueDistinctFromPostedCash: true,
    });
  });

  app.get('/api/reports/business', async (c) => {
    const gated = await gate(c);
    if ('error' in gated) {
      return gated.error;
    }
    const businessId = c.req.query('businessId');
    const prefs = await ownerPrefs(gated.database, gated.session.user.id);
    const defaults = currentMonthRange(prefs.todayOn);
    const fromOn = c.req.query('fromOn') ?? defaults.fromOn;
    const toOn = c.req.query('toOn') ?? defaults.toOn;
    if (!businessId) {
      return c.json({ status: 'unavailable' });
    }
    if (!datePattern.test(fromOn) || !datePattern.test(toOn) || fromOn > toOn) {
      return jsonError('invalid_request', 'Date range is invalid', 400);
    }
    const pnl = await loadOwnerBusinessPnl(
      gated.database,
      gated.session.user.id,
      businessId,
      fromOn,
      toOn,
      gated.access.workspaceId,
    );
    if (!pnl) {
      return c.json({ status: 'unavailable' });
    }
    return c.json({
      status: 'available',
      pnl,
      profitDistinctFromPostedCash: true,
    });
  });
}
