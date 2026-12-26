import type { ReportDownload } from './report-downloads.js';

export function reportDownloadFixture(
  overrides: Partial<ReportDownload> = {},
): ReportDownload {
  return {
    workspaceName: 'Personal',
    timeZone: 'Asia/Colombo',
    generatedAt: '2026-12-26T08:00:00.000Z',
    currency: 'LKR',
    fromOn: '2026-12-01',
    toOn: '2026-12-02',
    filters: {
      account: 'Cash',
      category: 'All categories',
      tag: 'All tags',
    },
    incomeMinor: 100000,
    expenseMinor: 20000,
    netMinor: 80000,
    categories: [
      { name: 'Food', spentMinor: 25000 },
      { name: 'Refunds', spentMinor: -6000 },
    ],
    uncategorisedMinor: 1000,
    heatmap: [
      { on: '2026-12-01', expenseMinor: 26000 },
      { on: '2026-12-02', expenseMinor: -6000 },
    ],
    comparison: {
      currentMinor: 20000,
      previousMinor: 15000,
      deltaMinor: 5000,
      previousFromOn: '2026-11-29',
      previousToOn: '2026-11-30',
    },
    unconverted: [{ amountMinor: 1234, currency: 'JPY' }],
    empty: false,
    minorUnits: { LKR: 2, JPY: 0, KWD: 3 },
    ...overrides,
  };
}
