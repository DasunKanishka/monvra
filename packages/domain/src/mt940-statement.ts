import {
  parseSignedMajorToMinor,
  parseStatementDate,
  type ParsedStatementLine,
} from './import-line.js';

function statementCurrency(contents: string): string {
  const match = /:60[FM]:[CD]\d{6}([A-Z]{3})/.exec(contents);
  if (!match?.[1]) {
    throw new Error('MT940 currency is missing');
  }
  return match[1];
}

function mt940Date(value: string): string {
  if (!/^\d{6}$/.test(value)) {
    throw new Error('MT940 date is invalid');
  }
  return parseStatementDate(
    `20${value.slice(0, 2)}-${value.slice(2, 4)}-${value.slice(4, 6)}`,
  );
}

export function parseMt940Statement(contents: string): ParsedStatementLine[] {
  const currency = statementCurrency(contents);
  const lines: ParsedStatementLine[] = [];
  const blocks = contents.split(/(?=:61:)/).slice(1);

  if (blocks.length === 0) {
    throw new Error('MT940 transactions are missing');
  }

  for (const [index, block] of blocks.entries()) {
    const statement =
      /^:61:(\d{6})(?:\d{4})?(R?[DC])([0-9]+,[0-9]{0,2}|[0-9]+)/.exec(block);
    if (!statement) {
      throw new Error('MT940 statement line is invalid');
    }
    const descriptionMatch = /:86:([^\n:]*)/.exec(block);
    const description = descriptionMatch?.[1]?.trim();
    if (!description) {
      throw new Error('MT940 description is missing');
    }

    const mark = statement[2]!;
    const amount = statement[3]!.replace(',', '.');
    const unsigned = parseSignedMajorToMinor(amount, currency);
    const debit = mark === 'D' || mark === 'RD';
    lines.push({
      postedOn: mt940Date(statement[1]!),
      amountMinor: debit ? -Math.abs(unsigned) : Math.abs(unsigned),
      currency,
      description,
      sourceRow: index + 1,
    });
  }

  return lines;
}
