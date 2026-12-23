import * as z from 'zod';

const envSchema = z.object({
  MONVRA_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().positive().default(8787),
  DATABASE_URL: z.string().min(1).optional(),
  // Better Auth requires a high-entropy secret of at least 32 characters.
  // Source: https://better-auth.com/docs/installation
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.string().url().optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  TURNSTILE_SITE_KEY: z.string().min(1).optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(input: Record<string, string | undefined>): AppEnv {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error('Invalid environment');
  }
  const hasSecret = Boolean(parsed.data.TURNSTILE_SECRET_KEY);
  const hasSite = Boolean(parsed.data.TURNSTILE_SITE_KEY);
  if (hasSecret !== hasSite) {
    throw new Error('Invalid environment');
  }
  return parsed.data;
}
