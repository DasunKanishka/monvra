import {
  parseSignedMajorToMinor,
  parseStatementDate,
  type ParsedStatementLine,
} from './import-line.js';

export type ParsedStatement = {
  lines: ParsedStatementLine[];
  warnings: string[];
};

const KNOWN_OFX_TAGS = new Set([
  'OFX',
  'SIGNONMSGSRSV1',
  'SONRS',
  'STATUS',
  'CODE',
  'SEVERITY',
  'DTSERVER',
  'LANGUAGE',
  'BANKMSGSRSV1',
  'STMTTRNRS',
  'TRNUID',
  'STMTRS',
  'CURDEF',
  'BANKACCTFROM',
  'BANKID',
  'ACCTID',
  'ACCTTYPE',
  'BANKTRANLIST',
  'DTSTART',
  'DTEND',
  'STMTTRN',
  'TRNTYPE',
  'DTPOSTED',
  'DTUSER',
  'TRNAMT',
  'FITID',
  'CHECKNUM',
  'REFNUM',
  'NAME',
  'MEMO',
  'PAYEE',
  'LEDGERBAL',
  'AVAILBAL',
  'BALAMT',
  'DTASOF',
]);

function tagValue(block: string, tag: string): string | undefined {
  const pattern = new RegExp(`<${tag}>([^<\\r\\n]*)(?:</${tag}>)?`, 'i');
  const match = pattern.exec(block);
  const value = match?.[1]?.trim();
  return value ? value : undefined;
}

function ofxDate(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length < 8) {
    throw new Error('OFX date is invalid');
  }
  return parseStatementDate(
    `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`,
  );
}

export function parseOfxStatement(contents: string): ParsedStatement {
  const currency = tagValue(contents, 'CURDEF');
  if (!currency) {
    throw new Error('OFX currency is missing');
  }

  const warnings: string[] = [];
  const blocks = contents.split(/<STMTTRN>/i).slice(1);
  if (blocks.length === 0) {
    throw new Error('OFX transactions are missing');
  }

  const lines = blocks.map((block, index) => {
    const amount = tagValue(block, 'TRNAMT');
    const posted = tagValue(block, 'DTPOSTED');
    const description = tagValue(block, 'NAME') ?? tagValue(block, 'MEMO');
    if (!amount) {
      throw new Error('OFX TRNAMT is missing');
    }
    if (!posted) {
      throw new Error('OFX DTPOSTED is missing');
    }
    if (!description) {
      throw new Error('OFX description is missing');
    }

    for (const match of block.matchAll(/<([A-Z0-9.]+)>/gi)) {
      const tag = match[1]!.toUpperCase();
      if (!KNOWN_OFX_TAGS.has(tag)) {
        const warning = `Unread QFX extension: ${tag}`;
        if (!warnings.includes(warning)) {
          warnings.push(warning);
        }
      }
    }

    return {
      postedOn: ofxDate(posted),
      amountMinor: parseSignedMajorToMinor(amount, currency),
      currency,
      description,
      sourceRow: index + 1,
    };
  });

  return { lines, warnings };
}
