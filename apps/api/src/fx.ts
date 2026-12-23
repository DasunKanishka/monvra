import { getCurrency, parseRateDecimal, type RateSource } from '@monvra/domain';
import { z } from 'zod';

export const rateCreateSchema = z.object({
  baseCurrency: z.string(),
  quoteCurrency: z.string(),
  rate: z.string(),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export type StoredRate = {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  numerator: number;
  denominator: number;
  source: RateSource;
  effectiveOn: string;
  recordedAt: string;
};

export type RateRow = {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  numerator: string | number;
  denominator: string | number;
  source: string;
  effectiveOn: Date | string;
  recordedAt: Date | string;
};

function asSafeInteger(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Rate ratio exceeds safe integer range');
  }
  return parsed;
}

function asDateOnly(value: Date | string): string {
  if (typeof value === 'string') {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

function asTimestamp(value: Date | string): string {
  if (typeof value === 'string') {
    return new Date(value).toISOString();
  }
  return value.toISOString();
}

export function parseRateCreate(input: unknown): {
  baseCurrency: string;
  quoteCurrency: string;
  numerator: number;
  denominator: number;
  effectiveOn: string;
} | null {
  const parsed = rateCreateSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  try {
    const base = getCurrency(parsed.data.baseCurrency);
    const quote = getCurrency(parsed.data.quoteCurrency);
    if (base.code === quote.code) {
      return null;
    }
    const ratio = parseRateDecimal(parsed.data.rate);
    return {
      baseCurrency: base.code,
      quoteCurrency: quote.code,
      numerator: ratio.numerator,
      denominator: ratio.denominator,
      effectiveOn: parsed.data.effectiveOn,
    };
  } catch {
    return null;
  }
}

export function serializeRate(row: RateRow): StoredRate {
  return {
    id: row.id,
    baseCurrency: row.baseCurrency,
    quoteCurrency: row.quoteCurrency,
    numerator: asSafeInteger(row.numerator),
    denominator: asSafeInteger(row.denominator),
    source: row.source as RateSource,
    effectiveOn: asDateOnly(row.effectiveOn),
    recordedAt: asTimestamp(row.recordedAt),
  };
}
