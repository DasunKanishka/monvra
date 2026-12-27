import {
  parseMappedSpreadsheet,
  type ExtractedSpreadsheet,
  type SpreadsheetCell,
  type SpreadsheetColumnMap,
  type SpreadsheetEpoch,
} from '@monvra/domain';
import { createRequire } from 'node:module';
import type { CellValue, Workbook as ExcelWorkbook } from 'exceljs';

// ExcelJS 4.4.0 is CommonJS and does not provide ESM named exports.
const { Workbook } = createRequire(import.meta.url)('exceljs') as {
  Workbook: new () => ExcelWorkbook;
};

export const MAX_SPREADSHEET_BYTES = 512 * 1024;
export const MAX_SPREADSHEET_BASE64_CHARS = 699_052;

const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_EOCD = 0x06054b50;
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

export type SpreadsheetParser = 'xls' | 'xlsx';

export type InspectedSpreadsheet = {
  sheets: Array<{ name: string; headers: string[] }>;
};

function decodeBase64(contentsBase64: string): Buffer {
  if (
    contentsBase64.length === 0 ||
    contentsBase64.length > MAX_SPREADSHEET_BASE64_CHARS ||
    contentsBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(contentsBase64)
  ) {
    throw new Error('Spreadsheet is invalid');
  }
  const bytes = Buffer.from(contentsBase64, 'base64');
  if (bytes.length === 0 || bytes.toString('base64') !== contentsBase64) {
    throw new Error('Spreadsheet is invalid');
  }
  if (bytes.length > MAX_SPREADSHEET_BYTES) {
    throw new Error('Spreadsheet is invalid');
  }
  return bytes;
}

function zipEntryNames(bytes: Buffer): string[] {
  for (let index = bytes.length - 22; index >= 0; index -= 1) {
    if (bytes.readUInt32LE(index) !== ZIP_EOCD) {
      continue;
    }
    const count = bytes.readUInt16LE(index + 10);
    let offset = bytes.readUInt32LE(index + 16);
    const names: string[] = [];
    for (let entry = 0; entry < count; entry += 1) {
      if (
        offset + 46 > bytes.length ||
        bytes.readUInt32LE(offset) !== ZIP_CENTRAL
      ) {
        throw new Error('Spreadsheet is invalid');
      }
      const nameLength = bytes.readUInt16LE(offset + 28);
      const extraLength = bytes.readUInt16LE(offset + 30);
      const commentLength = bytes.readUInt16LE(offset + 32);
      const nameStart = offset + 46;
      const nameEnd = nameStart + nameLength;
      if (nameEnd > bytes.length) {
        throw new Error('Spreadsheet is invalid');
      }
      names.push(bytes.subarray(nameStart, nameEnd).toString('utf8'));
      offset = nameEnd + extraLength + commentLength;
    }
    return names;
  }
  throw new Error('Spreadsheet is invalid');
}

function assertReadableXlsx(bytes: Buffer): void {
  if (
    bytes.length >= OLE_MAGIC.length &&
    bytes.subarray(0, 8).equals(OLE_MAGIC)
  ) {
    throw new Error('Spreadsheet is invalid');
  }
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== ZIP_LOCAL) {
    throw new Error('Spreadsheet is invalid');
  }
  const names = zipEntryNames(bytes);
  if (
    names.some(
      (name) =>
        /(^|\/)vbaProject\.bin$/i.test(name) ||
        /(^|\/)EncryptionInfo$/i.test(name) ||
        /(^|\/)EncryptedPackage$/i.test(name),
    )
  ) {
    throw new Error('Spreadsheet is invalid');
  }
}

function isoFromDate(value: Date): string {
  const year = String(value.getFullYear()).padStart(4, '0');
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function cellFromValue(value: CellValue): SpreadsheetCell {
  if (value === null || value === undefined || value === '') {
    return { kind: 'empty' };
  }
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? { kind: 'number', value }
      : { kind: 'empty' };
  }
  if (typeof value === 'string') {
    return { kind: 'text', text: value };
  }
  if (typeof value === 'boolean') {
    return { kind: 'text', text: value ? 'TRUE' : 'FALSE' };
  }
  if (value instanceof Date) {
    return { kind: 'text', text: isoFromDate(value) };
  }
  if ('error' in value) {
    throw new Error('Spreadsheet cell is unreadable');
  }
  if ('richText' in value) {
    return {
      kind: 'text',
      text: value.richText.map((part) => part.text).join(''),
    };
  }
  if ('hyperlink' in value) {
    return { kind: 'text', text: value.text };
  }
  if ('formula' in value || 'sharedFormula' in value) {
    return {
      kind: 'formula',
      cached: value.result === undefined ? null : cellFromValue(value.result),
    };
  }
  throw new Error('Spreadsheet cell is unreadable');
}

function headerText(cell: SpreadsheetCell): string {
  if (cell.kind === 'text') {
    return cell.text.trim();
  }
  if (cell.kind === 'number' && Number.isFinite(cell.value)) {
    return String(cell.value);
  }
  if (cell.kind === 'formula') {
    return cell.cached ? headerText(cell.cached) : '';
  }
  return '';
}

function extractSheet(
  workbook: ExcelWorkbook,
  worksheetName: string | undefined,
): { extracted: ExtractedSpreadsheet; epoch: SpreadsheetEpoch } {
  const sheet = worksheetName
    ? workbook.getWorksheet(worksheetName)
    : workbook.worksheets[0];
  if (!sheet) {
    throw new Error('Spreadsheet worksheet is missing');
  }

  const headerRow = sheet.getRow(1);
  const columnCount = Math.max(headerRow.cellCount, sheet.columnCount);
  const headers: string[] = [];
  for (let column = 1; column <= columnCount; column += 1) {
    headers.push(headerText(cellFromValue(headerRow.getCell(column).value)));
  }
  while (headers.length > 0 && headers[headers.length - 1] === '') {
    headers.pop();
  }
  if (headers.length === 0 || headers.every((header) => header === '')) {
    throw new Error('Spreadsheet is empty');
  }

  const rows: SpreadsheetCell[][] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }
    const cells = headers.map((_, index) =>
      cellFromValue(row.getCell(index + 1).value),
    );
    if (cells.every((cell) => cell.kind === 'empty')) {
      return;
    }
    rows.push(cells);
  });

  return {
    extracted: { headers, rows },
    epoch: workbook.properties.date1904 ? '1904' : '1900',
  };
}

async function loadWorkbook(
  parser: SpreadsheetParser,
  contentsBase64: string,
): Promise<{ bytes: Buffer; workbook: ExcelWorkbook }> {
  if (parser === 'xls') {
    throw new Error('Spreadsheet format is unsupported');
  }
  const bytes = decodeBase64(contentsBase64);
  assertReadableXlsx(bytes);
  const workbook = new Workbook();
  // ExcelJS 4.4.0 documents buffer load: https://github.com/exceljs/exceljs#reading-xlsx
  await workbook.xlsx.load(bytes as never);
  if (workbook.worksheets.length === 0) {
    throw new Error('Spreadsheet is empty');
  }
  return { bytes, workbook };
}

export async function inspectSpreadsheet(input: {
  parser: SpreadsheetParser;
  contentsBase64: string;
}): Promise<InspectedSpreadsheet> {
  const { workbook } = await loadWorkbook(input.parser, input.contentsBase64);
  return {
    sheets: workbook.worksheets.map((sheet) => {
      const headerRow = sheet.getRow(1);
      const columnCount = Math.max(headerRow.cellCount, sheet.columnCount);
      const headers: string[] = [];
      for (let column = 1; column <= columnCount; column += 1) {
        headers.push(
          headerText(cellFromValue(headerRow.getCell(column).value)),
        );
      }
      while (headers.length > 0 && headers[headers.length - 1] === '') {
        headers.pop();
      }
      return { name: sheet.name, headers };
    }),
  };
}

export async function parseSpreadsheetPreview(input: {
  parser: SpreadsheetParser;
  contentsBase64: string;
  mapping: SpreadsheetColumnMap;
  worksheet?: string | undefined;
  currency: string;
}): Promise<{
  bytes: Buffer;
  lines: ReturnType<typeof parseMappedSpreadsheet>;
}> {
  const { bytes, workbook } = await loadWorkbook(
    input.parser,
    input.contentsBase64,
  );
  const { extracted, epoch } = extractSheet(workbook, input.worksheet);
  return {
    bytes,
    lines: parseMappedSpreadsheet(
      extracted,
      input.mapping,
      input.currency,
      epoch,
    ),
  };
}
