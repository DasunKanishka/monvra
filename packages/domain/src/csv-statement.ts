import {
  parseSignedMajorToMinor,
  parseStatementDate,
  type ParsedStatementLine,
} from './import-line.js';

export type CsvColumnMap = {
  date: string;
  amount: string;
  description: string;
};

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]!;
    if (quoted) {
      if (character === '"') {
        if (csv[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += character;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === ',') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (character === '\n') {
      row.push(cell);
      if (row.some((value) => value.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
      continue;
    }
    if (character !== '\r') {
      cell += character;
    }
  }

  if (quoted) {
    throw new Error('CSV is invalid');
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

export function parseMappedCsv(
  csv: string,
  map: CsvColumnMap,
  currency: string,
): ParsedStatementLine[] {
  if (!map.date.trim() || !map.amount.trim() || !map.description.trim()) {
    throw new Error('CSV column map is incomplete');
  }

  const rows = parseCsvRows(csv);
  const header = rows[0];
  if (!header) {
    throw new Error('CSV header is missing');
  }

  const dateIndex = header.findIndex((column) => column.trim() === map.date);
  const amountIndex = header.findIndex(
    (column) => column.trim() === map.amount,
  );
  const descriptionIndex = header.findIndex(
    (column) => column.trim() === map.description,
  );
  if (dateIndex < 0 || amountIndex < 0 || descriptionIndex < 0) {
    throw new Error('CSV column is missing');
  }

  return rows.slice(1).map((row, offset) => {
    const amount = row[amountIndex]?.trim() ?? '';
    const description = row[descriptionIndex]?.trim() ?? '';
    const date = row[dateIndex]?.trim() ?? '';
    if (!amount) {
      throw new Error('CSV amount is missing');
    }
    if (!description) {
      throw new Error('CSV description is missing');
    }
    return {
      postedOn: parseStatementDate(date),
      amountMinor: parseSignedMajorToMinor(amount, currency),
      currency,
      description,
      sourceRow: offset + 2,
    };
  });
}
