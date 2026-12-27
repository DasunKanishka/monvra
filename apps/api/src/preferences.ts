import { isCurrencyCode } from '@monvra/domain';
import { z } from 'zod';

export type UserPreferences = {
  name: string;
  locale: 'en';
  timeZone: string;
  primaryCurrency: string;
};

function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const preferencesUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  locale: z.literal('en'),
  timeZone: z.string().refine(isValidTimeZone),
  primaryCurrency: z.string().refine(isCurrencyCode),
});

export function parsePreferencesUpdate(input: unknown): UserPreferences | null {
  const parsed = preferencesUpdateSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
