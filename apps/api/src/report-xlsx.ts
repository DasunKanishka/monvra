import { createRequire } from 'node:module';
import type { CellValue, Workbook as ExcelWorkbook } from 'exceljs';
import {
  decimalAmount,
  reportDownloadSections,
  type ReportDownload,
} from './report-downloads.js';

export async function generateReportXlsx(
  report: ReportDownload,
): Promise<Buffer> {
  const { Workbook } = createRequire(import.meta.url)('exceljs') as {
    Workbook: new () => ExcelWorkbook;
  };
  const workbook = new Workbook();
  workbook.creator = 'Monvra';

  for (const section of reportDownloadSections(report)) {
    const sheet = workbook.addWorksheet(section.name, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = [
      { header: section.headers[0], width: 36 },
      {
        header: section.headers[1],
        width: section.name === 'Summary' ? 60 : 20,
      },
      { header: 'Currency', width: 12 },
      { header: 'Exact minor units', width: 22 },
    ];
    sheet.getRow(1).font = { bold: true };

    for (const [label, value] of section.rows) {
      if (typeof value === 'string') {
        sheet.addRow([label, value] as CellValue[]);
      } else {
        const precise = String(Math.abs(value.amountMinor)).length <= 15;
        const decimal = decimalAmount(value);
        const row = sheet.addRow([
          label,
          precise ? Number(decimal) : decimal,
          value.currency,
          precise ? value.amountMinor : String(value.amountMinor),
        ]);
        if (precise) {
          row.getCell(2).numFmt =
            value.minorUnit === 0
              ? '#,##0'
              : `#,##0.${'0'.repeat(value.minorUnit)}`;
        }
        row.getCell(2).alignment = { horizontal: 'right' };
      }
    }
    sheet.eachRow((row) => {
      row.getCell(1).alignment = { vertical: 'top', wrapText: true };
      const cell = row.getCell(2);
      cell.alignment = {
        ...cell.alignment,
        vertical: 'top',
        wrapText: true,
      };
    });
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
