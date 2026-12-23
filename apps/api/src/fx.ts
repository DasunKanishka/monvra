import {
  createMoney,
  createRateRatio,
  getCurrency,
  parseRateDecimal,
  type DatedRate,
  type RateSource,
} from '@monvra/domain';
import { z } from 'zod';

export const rateCreateSchema = z.object({
  baseCurrency: z.string(),
  quoteCurrency: z.string(),
  rate: z.string(),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const convertSchema = z.object({
  amountMinor: z.number().int(),
  currency: z.string(),
  targetCurrency: z.string(),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  overrideRate: z.string().optional(),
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

export function asDateOnly(value: Date | string): string {
  if (typeof value === 'string') {
    return value.slice(0, 10);
  }
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

export function parseConvert(input: unknown): {
  amountMinor: number;
  currency: string;
  targetCurrency: string;
  effectiveOn: string;
  overrideRate?: string;
} | null {
  const parsed = convertSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  try {
    getCurrency(parsed.data.currency);
    getCurrency(parsed.data.targetCurrency);
    createMoney(parsed.data.amountMinor, parsed.data.currency);
    if (parsed.data.overrideRate) {
      parseRateDecimal(parsed.data.overrideRate);
    }
    return {
      amountMinor: parsed.data.amountMinor,
      currency: parsed.data.currency,
      targetCurrency: parsed.data.targetCurrency,
      effectiveOn: parsed.data.effectiveOn,
      ...(parsed.data.overrideRate
        ? { overrideRate: parsed.data.overrideRate }
        : {}),
    };
  } catch {
    return null;
  }
}

export function toDatedRate(row: RateRow): DatedRate {
  const stored = serializeRate(row);
  return {
    id: stored.id,
    baseCurrency: stored.baseCurrency as DatedRate['baseCurrency'],
    quoteCurrency: stored.quoteCurrency as DatedRate['quoteCurrency'],
    numerator: stored.numerator,
    denominator: stored.denominator,
    source: stored.source,
    effectiveOn: stored.effectiveOn,
    recordedAt: stored.recordedAt,
  };
}

export function overrideRatio(
  currency: string,
  targetCurrency: string,
  overrideRate: string,
) {
  const ratio = parseRateDecimal(overrideRate);
  return createRateRatio(
    currency,
    targetCurrency,
    ratio.numerator,
    ratio.denominator,
  );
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
