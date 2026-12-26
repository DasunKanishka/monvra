import * as z from 'zod';
import { validTrustedProxies } from './request-limits.js';

const envSchema = z.object({
  MONVRA_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().positive().default(8787),
  DATABASE_URL: z.string().min(1).optional(),
  // Better Auth requires a high-entropy secret of at least 32 characters.
  // Source: https://better-auth.com/docs/installation
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.string().url().optional(),
  MONVRA_OWNER_EMAIL: z.string().optional(),
  MONVRA_PRIVATE_DATABASE: z.enum(['true', 'false']).optional(),
  MONVRA_TRUSTED_PROXIES: z
    .string()
    .refine(validTrustedProxies, 'Expected IP addresses or CIDR ranges')
    .optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  TURNSTILE_SITE_KEY: z.string().min(1).optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

function parseUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isPrivateDatabaseHost(host: string): boolean {
  if (host === 'localhost' || host === '[::1]') return true;
  if (/^[a-z][a-z0-9-]*$/.test(host)) return true;
  const parts = host.split('.').map(Number);
  if (
    parts.length !== 4 ||
    !/^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    parts.some((part) => part > 255)
  ) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168)
  );
}

export function productionDatabaseUrl(
  value: string | undefined,
  privateNetwork = false,
): string | null {
  const url = parseUrl(value);
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    url.hash ||
    url.pathname.length < 2
  ) {
    return null;
  }
  let password: string;
  try {
    password = decodeURIComponent(url.password);
  } catch {
    return null;
  }
  if (
    password.length < 12 ||
    /^(monvra|postgres|password|changeme|change-me|example|secret)/i.test(
      password,
    )
  ) {
    return null;
  }

  const allowed = new Set([
    'sslmode',
    'channel_binding',
    'application_name',
    'connect_timeout',
    'sslrootcert',
  ]);
  const seen = new Set<string>();
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || seen.has(key)) return null;
    seen.add(key);
  }
  const mode = url.searchParams.get('sslmode');
  const privateHost =
    privateNetwork && isPrivateDatabaseHost(url.hostname.toLowerCase());
  if (privateHost && (mode === null || mode === 'disable')) {
    url.searchParams.set('sslmode', 'disable');
    return url.toString();
  }
  if (
    mode !== null &&
    !['require', 'prefer', 'verify-ca', 'verify-full'].includes(mode)
  ) {
    return null;
  }
  url.searchParams.set('sslmode', 'verify-full');
  return url.toString();
}

export function parseEnv(
  input: Record<string, string | undefined>,
  options: { hyperdrive?: boolean } = {},
): AppEnv {
  const parsed = envSchema.safeParse(input);
  const production = input.MONVRA_ENV === 'production';
  if (!parsed.success) {
    if (production) {
      const fields = new Set(
        parsed.error.issues.map((issue) => String(issue.path[0])),
      );
      for (const key of [
        'DATABASE_URL',
        'BETTER_AUTH_SECRET',
        'BETTER_AUTH_URL',
        'MONVRA_OWNER_EMAIL',
      ]) {
        if (!input[key]) fields.add(key);
      }
      throw new Error(`Invalid environment: ${[...fields].join(', ')}`);
    }
    throw new Error('Invalid environment');
  }
  const env = parsed.data;
  const hasSecret = Boolean(env.TURNSTILE_SECRET_KEY);
  const hasSite = Boolean(env.TURNSTILE_SITE_KEY);
  if (hasSecret !== hasSite) {
    throw new Error(
      production
        ? 'Invalid environment: TURNSTILE_SECRET_KEY, TURNSTILE_SITE_KEY'
        : 'Invalid environment',
    );
  }
  if (!production) return env;

  const invalid: string[] = [];
  const database = options.hyperdrive
    ? (env.DATABASE_URL ?? null)
    : productionDatabaseUrl(
        env.DATABASE_URL,
        env.MONVRA_PRIVATE_DATABASE === 'true',
      );
  if (!database) invalid.push('DATABASE_URL');

  const secret = env.BETTER_AUTH_SECRET;
  if (
    /change[-_ ]?me|replace[-_ ]?me|placeholder|your[-_ ]?secret|example|test-only|development|default[-_ ]?secret/i.test(
      secret,
    ) ||
    new Set(secret).size < 8
  ) {
    invalid.push('BETTER_AUTH_SECRET');
  }

  const publicUrl = parseUrl(env.BETTER_AUTH_URL);
  if (
    !publicUrl ||
    publicUrl.protocol !== 'https:' ||
    publicUrl.username ||
    publicUrl.password ||
    publicUrl.pathname !== '/' ||
    publicUrl.search ||
    publicUrl.hash ||
    publicUrl.hostname === 'localhost' ||
    publicUrl.hostname.endsWith('.localhost') ||
    publicUrl.hostname === '127.0.0.1' ||
    publicUrl.hostname === '[::1]'
  ) {
    invalid.push('BETTER_AUTH_URL');
  }

  const owner = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email())
    .safeParse(env.MONVRA_OWNER_EMAIL);
  if (!owner.success) invalid.push('MONVRA_OWNER_EMAIL');

  if (invalid.length) {
    throw new Error(`Invalid environment: ${invalid.join(', ')}`);
  }
  return {
    ...env,
    DATABASE_URL: database!,
    BETTER_AUTH_URL: publicUrl!.origin,
    MONVRA_OWNER_EMAIL: owner.data!,
  };
}
