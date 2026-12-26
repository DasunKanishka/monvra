import type { Pool } from 'pg';
import type { buildOverviewReport } from './reporting.js';

export type ReportDownloadFormat = 'pdf' | 'xlsx';

export type ReportDownloadAmount = {
  amountMinor: number;
  currency: string;
  minorUnit: number;
};

export type ReportDownload = {
  workspaceName: string;
  timeZone: string;
  generatedAt: string;
  currency: string;
  fromOn: string;
  toOn: string;
  filters: { account: string; category: string; tag: string };
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  categories: Array<{ name: string; spentMinor: number }>;
  uncategorisedMinor: number;
  heatmap: Array<{ on: string; expenseMinor: number }>;
  comparison: {
    currentMinor: number;
    previousMinor: number;
    deltaMinor: number;
    previousFromOn: string;
    previousToOn: string;
  };
  unconverted: Array<{ amountMinor: number; currency: string }>;
  empty: boolean;
  minorUnits: Record<string, number>;
};

type Overview = Exclude<
  Awaited<ReturnType<typeof buildOverviewReport>>,
  { error: Response }
>;

export const EMPTY_REPORT_MESSAGE =
  'No posted report figures for the applied filters.';
export const UNCONVERTED_REPORT_MESSAGE =
  'Converted totals exclude unconverted amounts. See the unconverted amounts section.';

export function decimalAmount(input: ReportDownloadAmount): string {
  if (!Number.isSafeInteger(input.amountMinor)) {
    throw new Error('Money exceeds safe integer range');
  }
  const negative = input.amountMinor < 0;
  const digits = String(Math.abs(input.amountMinor));
  const sign = negative ? '-' : '';
  if (input.minorUnit === 0) return `${sign}${digits}`;
  const padded = digits.padStart(input.minorUnit + 1, '0');
  return `${sign}${padded.slice(0, -input.minorUnit)}.${padded.slice(-input.minorUnit)}`;
}

function calendarTime(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10) === value ? date.getTime() : null;
}

export function validateReportDownloadRange(
  fromOn: string,
  toOn: string,
): string | null {
  const start = calendarTime(fromOn);
  const end = calendarTime(toOn);
  if (start === null || end === null || start > end) {
    return 'Date range is invalid';
  }
  const days = Math.round((end - start) / 86_400_000) + 1;
  if (days > 3660) {
    return 'Choose a shorter date range. PDF and XLSX downloads support up to 3,660 days.';
  }
  return null;
}

export async function loadReportDownload(
  database: Pool,
  userId: string,
  workspaceId: string,
  report: Overview,
): Promise<ReportDownload> {
  const categoryIds = [
    ...new Set([
      ...report.categories.map((row) => row.categoryId),
      ...(report.categoryId ? [report.categoryId] : []),
    ]),
  ];
  const currencies = [
    ...new Set([
      report.currency,
      ...report.unconverted.map((row) => row.currency),
    ]),
  ];
  const [metadata, accounts, categories, tags, currencyRows] =
    await Promise.all([
      database.query<{ name: string; timeZone: string }>(
        `SELECT w.name, u."timeZone" FROM "workspace" w
         CROSS JOIN "user" u WHERE w.id = $1 AND u.id = $2`,
        [workspaceId, userId],
      ),
      database.query<{ id: string; name: string }>(
        `SELECT id, name FROM "financial_account" WHERE "workspaceId" = $1 AND id = $2`,
        [workspaceId, report.accountId],
      ),
      database.query<{ id: string; name: string }>(
        `SELECT id, name FROM "category" WHERE "workspaceId" = $1 AND id = ANY($2::text[])`,
        [workspaceId, categoryIds],
      ),
      database.query<{ id: string; name: string }>(
        `SELECT id, name FROM "tag" WHERE "workspaceId" = $1 AND id = $2`,
        [workspaceId, report.tagId],
      ),
      database.query<{ code: string; minorUnit: number }>(
        `SELECT code, "minorUnit" FROM "currency" WHERE code = ANY($1::text[])`,
        [currencies],
      ),
    ]);
  const meta = metadata.rows[0];
  if (!meta) throw new Error('Report metadata is unavailable');
  const minorUnits: Record<string, number> = {};
  for (const row of currencyRows.rows) {
    minorUnits[row.code] = row.minorUnit;
  }
  for (const currency of currencies) {
    if (minorUnits[currency] === undefined) {
      throw new Error('Report currency is unavailable');
    }
  }
  const categoryNames = new Map(
    categories.rows.map((row) => [row.id, row.name]),
  );
  return {
    workspaceName: meta.name,
    timeZone: meta.timeZone,
    generatedAt: new Date().toISOString(),
    currency: report.currency,
    fromOn: report.fromOn,
    toOn: report.toOn,
    filters: {
      account: report.accountId
        ? (accounts.rows[0]?.name ?? 'Unavailable account')
        : 'All accounts',
      category: report.categoryId
        ? (categoryNames.get(report.categoryId) ?? 'Unavailable category')
        : 'All categories',
      tag: report.tagId
        ? (tags.rows[0]?.name ?? 'Unavailable tag')
        : 'All tags',
    },
    incomeMinor: report.incomeMinor,
    expenseMinor: report.expenseMinor,
    netMinor: report.netMinor,
    categories: report.categories.map((row) => ({
      name: categoryNames.get(row.categoryId) ?? 'Unavailable category',
      spentMinor: row.spentMinor,
    })),
    uncategorisedMinor: report.uncategorisedMinor,
    heatmap: report.heatmap,
    comparison: report.comparison,
    unconverted: report.unconverted.map((row) => ({
      amountMinor: row.amountMinor,
      currency: row.currency,
    })),
    empty: report.empty,
    minorUnits,
  };
}

export type ReportDownloadCell = string | ReportDownloadAmount;

export type ReportDownloadSection = {
  name:
    'Summary' | 'Categories' | 'Daily expenses' | 'Comparison' | 'Unconverted';
  title: string;
  headers: [string, string];
  rows: Array<[string, ReportDownloadCell]>;
};

export function reportAmount(
  report: ReportDownload,
  amountMinor: number,
  currency = report.currency,
): ReportDownloadAmount {
  const minorUnit = report.minorUnits[currency];
  if (minorUnit === undefined) {
    throw new Error('Report currency is unavailable');
  }
  return { amountMinor, currency, minorUnit };
}

export function reportDownloadSections(
  report: ReportDownload,
): ReportDownloadSection[] {
  const amount = (value: number) => reportAmount(report, value);
  const generated = new Intl.DateTimeFormat('en-CA', {
    timeZone: report.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(report.generatedAt));
  const summary: Array<[string, ReportDownloadCell]> = [
    ['Workspace', report.workspaceName],
    ['From', report.fromOn],
    ['To', report.toOn],
    ['Account', report.filters.account],
    ['Category', report.filters.category],
    ['Tag', report.filters.tag],
    ['Reporting currency', report.currency],
    ['Time zone', report.timeZone],
    ['Generated', generated],
  ];
  if (report.empty) summary.push(['Status', EMPTY_REPORT_MESSAGE]);
  if (report.unconverted.length > 0) {
    summary.push(['Conversion notice', UNCONVERTED_REPORT_MESSAGE]);
  }
  summary.push(
    ['Income', amount(report.incomeMinor)],
    ['Expense', amount(report.expenseMinor)],
    ['Net', amount(report.netMinor)],
  );
  return [
    {
      name: 'Summary',
      title: 'Summary and filters',
      headers: ['Field', 'Value'],
      rows: summary,
    },
    {
      name: 'Categories',
      title: 'Spend by category',
      headers: ['Category', 'Spent'],
      rows: [
        ...report.categories.map((row): [string, ReportDownloadCell] => [
          row.name,
          amount(row.spentMinor),
        ]),
        ['Uncategorised', amount(report.uncategorisedMinor)],
      ],
    },
    {
      name: 'Daily expenses',
      title: 'Daily expenses',
      headers: ['Date', 'Expense'],
      rows: report.heatmap.map((row) => [row.on, amount(row.expenseMinor)]),
    },
    {
      name: 'Comparison',
      title: 'Prior range comparison',
      headers: ['Range', 'Expense'],
      rows: [
        [
          `${report.fromOn} to ${report.toOn}`,
          amount(report.comparison.currentMinor),
        ],
        [
          `${report.comparison.previousFromOn} to ${report.comparison.previousToOn}`,
          amount(report.comparison.previousMinor),
        ],
        ['Change', amount(report.comparison.deltaMinor)],
      ],
    },
    {
      name: 'Unconverted',
      title: 'Unconverted amounts',
      headers: ['Original currency', 'Amount'],
      rows: report.unconverted.map((row) => [
        row.currency,
        reportAmount(report, row.amountMinor, row.currency),
      ]),
    },
  ];
}
