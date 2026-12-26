import { expect, test } from 'vitest';
import { reportDownloadFixture } from './report-download-fixture.js';
import {
  generateReportPdf,
  UnsupportedReportCharactersError,
} from './report-pdf.js';
import { readReportPdf } from './report-pdf-fixture.js';

test('writes all report sections with signed amounts and a category chart', async () => {
  const buffer = await generateReportPdf(reportDownloadFixture());
  expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  const pdf = readReportPdf(buffer);
  const text = pdf.pages.join('\n');
  for (const expected of [
    'Summary and filters',
    'Spend by category',
    'Daily expenses',
    'Prior range comparison',
    'Unconverted amounts',
    'LKR 1,000.00',
    'LKR -60.00',
    'JPY 1,234',
    'exclude unconverted amounts',
    'Page 1 of 2',
  ]) {
    expect(text).toContain(expected);
  }
  expect(pdf.rectangles).toBeGreaterThanOrEqual(3);
  expect(text).not.toContain('private-transaction');
});

test('paginates long reports and repeats table headers', async () => {
  const buffer = await generateReportPdf(
    reportDownloadFixture({
      categories: [
        {
          name: 'Long category '.repeat(20) + 'EndOfLongCategory',
          spentMinor: 100,
        },
      ],
      heatmap: Array.from({ length: 120 }, (_, index) => ({
        on: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
        expenseMinor: index * 100,
      })),
    }),
  );
  const pdf = readReportPdf(buffer);
  expect(pdf.pages.length).toBeGreaterThan(2);
  expect(pdf.pages.join('\n')).toContain('EndOfLongCategory');
  const dailyPages = pdf.pages.filter((page) => page.includes('2026-0'));
  expect(dailyPages.length).toBeGreaterThan(1);
  for (const page of dailyPages) {
    if (/2026-0[1-4]-\d{2}/.test(page)) {
      expect(page).toContain('Date');
      expect(page).toContain('Expense');
    }
  }
  pdf.pages.forEach((page, index) => {
    expect(page).toContain(`Page ${index + 1} of ${pdf.pages.length}`);
  });
  expect(pdf.pages.join('\n')).toContain('2026-04-30');
});

test('renders Latin, Sinhala, and Tamil names', async () => {
  const buffer = await generateReportPdf(
    reportDownloadFixture({
      workspaceName: 'Café ආහාර உணவு',
    }),
  );
  const text = readReportPdf(buffer).pages.join('\n');
  expect(text).toContain('Café');
  expect(text).toContain('ආහාර');
  expect(text).toContain('உண');
  expect(buffer.toString('latin1')).toContain('NotoSansSinhala');
  expect(buffer.toString('latin1')).toContain('NotoSansTamil');
});

test('fails clearly when a character cannot be rendered', async () => {
  await expect(
    generateReportPdf(reportDownloadFixture({ workspaceName: '旅行 😀' })),
  ).rejects.toThrow(UnsupportedReportCharactersError);
  await expect(
    generateReportPdf(reportDownloadFixture({ workspaceName: '旅行 😀' })),
  ).rejects.toThrow(/XLSX/);
});

test('labels an empty report and omits its chart', async () => {
  const pdf = readReportPdf(
    await generateReportPdf(
      reportDownloadFixture({
        empty: true,
        incomeMinor: 0,
        expenseMinor: 0,
        netMinor: 0,
        categories: [],
        uncategorisedMinor: 0,
        unconverted: [],
      }),
    ),
  );
  expect(pdf.pages.join('\n')).toContain(
    'No posted report figures for the applied filters.',
  );
  expect(pdf.pages.join('\n')).not.toContain('Category spending chart');
  expect(pdf.rectangles).toBe(0);
});
