import { hashPassword } from 'better-auth/crypto';
import { Pool } from 'pg';

type OperatorAction = 'unlock' | 'reset-totp' | 'reset-password';

function readFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) {
    return undefined;
  }
  return args[index + 1];
}

function parseAction(args: string[]): OperatorAction | null {
  if (args.includes('--unlock')) {
    return 'unlock';
  }
  if (args.includes('--reset-totp')) {
    return 'reset-totp';
  }
  if (args.includes('--reset-password')) {
    return 'reset-password';
  }
  return null;
}

export async function runOperatorRecovery(
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const email = readFlag(args, '--email')?.trim().toLowerCase();
  const action = parseAction(args);
  const databaseUrl = env.DATABASE_URL;
  if (!email || !action || !databaseUrl) {
    throw new Error(
      'Usage: operator-recovery --email <email> --unlock|--reset-totp|--reset-password',
    );
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const user = await pool.query<{ id: string }>(
      'SELECT id FROM "user" WHERE email = $1',
      [email],
    );
    const userId = user.rows[0]?.id;
    if (!userId) {
      throw new Error('No identity record exists for that email');
    }

    if (action === 'unlock') {
      await pool.query(
        'UPDATE "twoFactor" SET "failedVerificationCount" = 0, "lockedUntil" = NULL WHERE "userId" = $1',
        [userId],
      );
    }

    if (action === 'reset-totp') {
      await pool.query('DELETE FROM "twoFactor" WHERE "userId" = $1', [userId]);
      await pool.query(
        'UPDATE "user" SET "twoFactorEnabled" = false, "updatedAt" = CURRENT_TIMESTAMP WHERE id = $1',
        [userId],
      );
      await pool.query('DELETE FROM "session" WHERE "userId" = $1', [userId]);
    }

    if (action === 'reset-password') {
      const password = env.MONVRA_OPERATOR_PASSWORD ?? '';
      if (password.length < 12 || password.length > 128) {
        throw new Error(
          'MONVRA_OPERATOR_PASSWORD must be 12 to 128 characters',
        );
      }
      const hashed = await hashPassword(password);
      await pool.query(
        'UPDATE "account" SET password = $1, "updatedAt" = CURRENT_TIMESTAMP WHERE "userId" = $2 AND "providerId" = $3',
        [hashed, userId, 'credential'],
      );
      await pool.query('DELETE FROM "session" WHERE "userId" = $1', [userId]);
    }
  } finally {
    await pool.end();
  }
}

const invokedDirectly = process.argv[1]?.includes('operator-recovery');
if (invokedDirectly) {
  runOperatorRecovery(process.argv.slice(2), process.env)
    .then(() => {
      console.info('Operator recovery completed');
    })
    .catch((error: unknown) => {
      console.error(
        error instanceof Error ? error.message : 'Operator recovery failed',
      );
      process.exitCode = 1;
    });
}
