import { getCurrency } from './currency.js';
import {
  parseSignedMajorToMinor,
  parseStatementDate,
  type ParsedStatementLine,
} from './import-line.js';
import {
  parseSpreadsheetSerialDate,
  type SpreadsheetEpoch,
} from './spreadsheet-date.js';

export type SpreadsheetColumnMap = {
  date: string;
  amount: string;
  description: string;
};

export type SpreadsheetCell =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number }
  | { kind: 'formula'; cached: SpreadsheetCell | null };

export type ExtractedSpreadsheet = {
  headers: string[];
  rows: SpreadsheetCell[][];
};

function resolvedCell(cell: SpreadsheetCell | undefined): SpreadsheetCell {
  if (!cell || cell.kind === 'empty') {
    return { kind: 'empty' };
  }
  if (cell.kind !== 'formula') {
    return cell;
  }
  if (!cell.cached || cell.cached.kind === 'formula') {
    throw new Error('Spreadsheet formula has no cached value');
  }
  return cell.cached;
}

function cellText(cell: SpreadsheetCell): string {
  if (cell.kind === 'text') {
    return cell.text.trim();
  }
  if (cell.kind === 'number' && Number.isFinite(cell.value)) {
    return String(cell.value);
  }
  return '';
}

function numberToMajorDecimal(value: number, currency: string): string {
  if (!Number.isFinite(value)) {
    throw new Error('Amount must use integer minor units');
  }
  const text = String(value);
  if (/e/i.test(text)) {
    throw new Error('Amount must use integer minor units');
  }
  const minorUnit = getCurrency(currency).minorUnit;
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  const [whole = '0', fraction = ''] = unsigned.split('.');
  if (fraction.length > minorUnit) {
    throw new Error('Amount must use integer minor units');
  }
  const padded = fraction.padEnd(minorUnit, '0');
  return `${negative ? '-' : ''}${whole}${minorUnit > 0 ? `.${padded}` : ''}`;
}

function parseSpreadsheetDateCell(
  cell: SpreadsheetCell,
  epoch: SpreadsheetEpoch,
): string {
  if (cell.kind === 'number') {
    const postedOn = parseSpreadsheetSerialDate({
      serial: cell.value,
      epoch,
    });
    if (!postedOn) {
      throw new Error('Statement date is invalid');
    }
    return postedOn;
  }

  const text = cellText(cell);
  if (!text) {
    throw new Error('Statement date is invalid');
  }
  return parseStatementDate(text);
}

function parseSpreadsheetAmountCell(
  cell: SpreadsheetCell,
  currency: string,
): number {
  if (cell.kind === 'number') {
    return parseSignedMajorToMinor(
      numberToMajorDecimal(cell.value, currency),
      currency,
    );
  }
  const text = cellText(cell);
  if (!text) {
    throw new Error('Spreadsheet amount is missing');
  }
  return parseSignedMajorToMinor(text, currency);
}

export function parseMappedSpreadsheet(
  sheet: ExtractedSpreadsheet,
  map: SpreadsheetColumnMap,
  currency: string,
  epoch: SpreadsheetEpoch,
): ParsedStatementLine[] {
  if (!map.date.trim() || !map.amount.trim() || !map.description.trim()) {
    throw new Error('Spreadsheet column map is incomplete');
  }

  const dateIndex = sheet.headers.findIndex(
    (column) => column.trim() === map.date,
  );
  const amountIndex = sheet.headers.findIndex(
    (column) => column.trim() === map.amount,
  );
  const descriptionIndex = sheet.headers.findIndex(
    (column) => column.trim() === map.description,
  );
  if (dateIndex < 0 || amountIndex < 0 || descriptionIndex < 0) {
    throw new Error('Spreadsheet column is missing');
  }

  return sheet.rows.map((row, offset) => {
    const description = cellText(resolvedCell(row[descriptionIndex]));
    if (!description) {
      throw new Error('Spreadsheet description is missing');
    }
    return {
      postedOn: parseSpreadsheetDateCell(resolvedCell(row[dateIndex]), epoch),
      amountMinor: parseSpreadsheetAmountCell(
        resolvedCell(row[amountIndex]),
        currency,
      ),
      currency,
      description,
      sourceRow: offset + 2,
    };
  });
}
