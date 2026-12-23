import * as z from 'zod';

const envSchema = z.object({
  MONVRA_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().positive().default(8787),
  DATABASE_URL: z.string().min(1).optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(input: Record<string, string | undefined>): AppEnv {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error('Invalid environment');
  }
  return parsed.data;
}
