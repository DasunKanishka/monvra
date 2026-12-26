import { getCurrency } from './currency.js';

export type ParsedStatementLine = {
  postedOn: string;
  amountMinor: number;
  currency: string;
  description: string;
  sourceRow: number;
};

const SIGNED_AMOUNT_PATTERN = /^-?(0|[1-9]\d*)(?:\.(\d+))?$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseSignedMajorToMinor(
  value: string,
  currency: string,
): number {
  const trimmed = value.trim();
  const match = SIGNED_AMOUNT_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error('Amount must use integer minor units');
  }

  const minorUnit = getCurrency(currency).minorUnit;
  const negative = trimmed.startsWith('-');
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > minorUnit) {
    throw new Error('Amount must use integer minor units');
  }

  const padded = fraction.padEnd(minorUnit, '0');
  const minor = Number(`${whole}${padded}`);
  if (!Number.isSafeInteger(minor)) {
    throw new Error('Amount must use integer minor units');
  }
  if (minor === 0) {
    throw new Error('Amount must be nonzero');
  }
  return negative ? -minor : minor;
}

export function parseStatementDate(value: string): string {
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Statement date is invalid');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new Error('Statement date is invalid');
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function normaliseImportDescription(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function fingerprintImportLine(input: {
  accountId: string;
  postedOn: string;
  amountMinor: number;
  currency: string;
  description: string;
}): Promise<string> {
  const canonical = [
    input.accountId,
    input.postedOn,
    String(input.amountMinor),
    input.currency,
    normaliseImportDescription(input.description),
  ].join('|');
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
