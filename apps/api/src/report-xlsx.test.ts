import { createRequire } from 'node:module';
import type { Workbook as ExcelWorkbook } from 'exceljs';
import { expect, test } from 'vitest';
import { reportDownloadFixture } from './report-download-fixture.js';
import { generateReportXlsx } from './report-xlsx.js';

const { Workbook } = createRequire(import.meta.url)('exceljs') as {
  Workbook: new () => ExcelWorkbook;
};

async function read(buffer: Buffer) {
  const workbook = new Workbook();
  await workbook.xlsx.load(
    buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
  );
  return workbook;
}

function rows(workbook: ExcelWorkbook, name: string): unknown[][] {
  const sheet = workbook.getWorksheet(name);
  if (!sheet) throw new Error(`Missing sheet ${name}`);
  const result: unknown[][] = [];
  sheet.eachRow((row) => {
    result.push((row.values as unknown[]).slice(1));
  });
  return result;
}

test('writes five readable sheets with numeric and exact amounts', async () => {
  const workbook = await read(
    await generateReportXlsx(reportDownloadFixture()),
  );
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
    'Summary',
    'Categories',
    'Daily expenses',
    'Comparison',
    'Unconverted',
  ]);
  for (const sheet of workbook.worksheets) {
    expect(sheet.getRow(1).font?.bold).toBe(true);
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.getColumn(1).width).toBeGreaterThan(10);
  }
  expect(rows(workbook, 'Summary')).toEqual(
    expect.arrayContaining([
      ['Income', 1000, 'LKR', 100000],
      ['Net', 800, 'LKR', 80000],
      [
        'Conversion notice',
        expect.stringContaining('exclude unconverted amounts'),
      ],
    ]),
  );
  expect(rows(workbook, 'Categories')).toEqual([
    ['Category', 'Spent', 'Currency', 'Exact minor units'],
    ['Food', 250, 'LKR', 25000],
    ['Refunds', -60, 'LKR', -6000],
    ['Uncategorised', 10, 'LKR', 1000],
  ]);
  expect(rows(workbook, 'Daily expenses')).toHaveLength(3);
  expect(rows(workbook, 'Comparison')).toContainEqual([
    'Change',
    50,
    'LKR',
    5000,
  ]);
  expect(rows(workbook, 'Unconverted')).toEqual([
    ['Original currency', 'Amount', 'Currency', 'Exact minor units'],
    ['JPY', 1234, 'JPY', 1234],
  ]);
});

test.each([
  ['JPY', 0, -1234, -1234, '#,##0'],
  ['LKR', 2, -1234, -12.34, '#,##0.00'],
  ['KWD', 3, 1234, 1.234, '#,##0.000'],
])(
  'formats %s amounts using the currency exponent',
  async (currency, exponent, minor, expected, format) => {
    const workbook = await read(
      await generateReportXlsx(
        reportDownloadFixture({
          currency,
          incomeMinor: minor,
          minorUnits: { [currency]: exponent },
          unconverted: [],
        }),
      ),
    );
    const sheet = workbook.getWorksheet('Summary')!;
    let found = false;
    sheet.eachRow((row) => {
      if (row.getCell(1).value === 'Income') {
        found = true;
        expect(row.getCell(2).value).toBe(expected);
        expect(row.getCell(2).numFmt).toBe(format);
        expect(row.getCell(4).value).toBe(minor);
      }
    });
    expect(found).toBe(true);
  },
);

test('preserves amounts beyond Excel precision and stores names as text', async () => {
  const names = ['=SUM(A1:A2)', '+cmd', '-cmd', '@cmd', 'https://example.com'];
  const workbook = await read(
    await generateReportXlsx(
      reportDownloadFixture({
        workspaceName: 'ආහාර உணவு',
        incomeMinor: Number.MAX_SAFE_INTEGER,
        categories: names.map((name) => ({ name, spentMinor: 100 })),
      }),
    ),
  );
  expect(rows(workbook, 'Summary')).toContainEqual([
    'Income',
    '90071992547409.91',
    'LKR',
    '9007199254740991',
  ]);
  expect(rows(workbook, 'Summary')).toContainEqual(['Workspace', 'ආහාර உணவு']);
  expect(
    rows(workbook, 'Categories')
      .slice(1, -1)
      .map((row) => row[0]),
  ).toEqual(names);
  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        expect(['string', 'number']).toContain(typeof cell.value);
        expect(cell.hyperlink).toBeFalsy();
      });
    });
  }
});

test('labels an empty workbook', async () => {
  const workbook = await read(
    await generateReportXlsx(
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
  expect(rows(workbook, 'Summary')).toContainEqual([
    'Status',
    'No posted report figures for the applied filters.',
  ]);
});
