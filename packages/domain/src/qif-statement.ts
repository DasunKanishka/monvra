import {
  parseSignedMajorToMinor,
  parseStatementDate,
  type ParsedStatementLine,
} from './import-line.js';

function qifDate(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return parseStatementDate(trimmed);
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(trimmed);
  if (!slash) {
    throw new Error('QIF date is invalid');
  }
  const month = slash[1]!.padStart(2, '0');
  const day = slash[2]!.padStart(2, '0');
  const year = slash[3]!.length === 2 ? `20${slash[3]}` : slash[3]!;
  return parseStatementDate(`${year}-${month}-${day}`);
}

export function parseQifStatement(
  contents: string,
  currency: string,
): ParsedStatementLine[] {
  const records = contents
    .split('^')
    .map((record) => record.trim())
    .filter((record) => record !== '');

  if (records.length === 0) {
    throw new Error('QIF transactions are missing');
  }

  return records.map((record, index) => {
    let date: string | undefined;
    let amount: string | undefined;
    let description: string | undefined;

    for (const rawLine of record.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('!Type:')) {
        continue;
      }
      if (line.startsWith('D')) {
        date = line.slice(1);
      } else if (line.startsWith('T') || line.startsWith('U')) {
        amount = line.slice(1);
      } else if (line.startsWith('P') || line.startsWith('M')) {
        description = description ?? line.slice(1);
      }
    }

    if (!date) {
      throw new Error('QIF date is missing');
    }
    if (!amount) {
      throw new Error('QIF amount is missing');
    }
    if (!description?.trim()) {
      throw new Error('QIF description is missing');
    }

    return {
      postedOn: qifDate(date),
      amountMinor: parseSignedMajorToMinor(amount.replace(/,/g, ''), currency),
      currency,
      description: description.trim(),
      sourceRow: index + 1,
    };
  });
}
