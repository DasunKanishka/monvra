import {
  parseSignedMajorToMinor,
  parseStatementDate,
  type ParsedStatementLine,
} from './import-line.js';

function innerText(block: string, tag: string): string | undefined {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const match = pattern.exec(block);
  const value = match?.[1]
    ?.replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return value ? value : undefined;
}

function amountCurrency(block: string): { amount: string; currency: string } {
  const match = /<Amt\b([^>]*)>([^<]+)<\/Amt>/i.exec(block);
  if (!match) {
    throw new Error('CAMT.053 amount is missing');
  }
  const currency = /\bCcy="([A-Z]{3})"/.exec(match[1] ?? '')?.[1];
  if (!currency) {
    throw new Error('CAMT.053 currency is missing');
  }
  return { amount: match[2]!.trim(), currency };
}

export function parseCamtStatement(contents: string): ParsedStatementLine[] {
  const entries = contents.split(/<Ntry>/i).slice(1);
  if (entries.length === 0) {
    throw new Error('CAMT.053 entries are missing');
  }

  return entries.map((entry, index) => {
    const { amount, currency } = amountCurrency(entry);
    const indicator = innerText(entry, 'CdtDbtInd');
    const booked =
      innerText(entry, 'Dt') ??
      innerText(entry, 'BookgDt') ??
      innerText(entry, 'ValDt');
    const description =
      innerText(entry, 'Ustrd') ??
      innerText(entry, 'AddtlNtryInf') ??
      innerText(entry, 'AddtlTxInf');

    if (!indicator || !/^(CRDT|DBIT)$/i.test(indicator)) {
      throw new Error('CAMT.053 credit or debit indicator is missing');
    }
    if (!booked) {
      throw new Error('CAMT.053 date is missing');
    }
    if (!description) {
      throw new Error('CAMT.053 description is missing');
    }

    const unsigned = parseSignedMajorToMinor(
      amount.replace(/^-/, ''),
      currency,
    );
    const amountMinor =
      indicator.toUpperCase() === 'DBIT'
        ? -Math.abs(unsigned)
        : Math.abs(unsigned);

    return {
      postedOn: parseStatementDate(booked.slice(0, 10)),
      amountMinor,
      currency,
      description,
      sourceRow: index + 1,
    };
  });
}
