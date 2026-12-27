import { createHash } from 'node:crypto';
import {
  apiKeyCanRead,
  apiKeyCanWrite,
  type ApiKeyScope,
} from '@monvra/domain';
import type { Pool } from 'pg';
import { jsonError } from './errors.js';

export type ApiKeyActor = {
  userId: string;
  scope: ApiKeyScope;
};

export function hashApiKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readBearerToken(headers: Headers): string | null {
  const header = headers.get('authorization');
  if (!header) {
    return null;
  }
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] ?? null;
}

export async function requireApiKeyActor(
  database: Pool | undefined,
  headers: Headers,
  write: boolean,
): Promise<{ actor: ApiKeyActor } | { error: Response }> {
  const token = readBearerToken(headers);
  if (!token || !database) {
    return {
      error: jsonError('unauthenticated', 'Authentication required', 401),
    };
  }

  const found = await database.query<{
    ownerUserId: string;
    scope: ApiKeyScope;
    revokedAt: Date | string | null;
  }>(
    `SELECT "ownerUserId", scope, "revokedAt"
     FROM "api_key"
     WHERE "keyHash" = $1`,
    [hashApiKey(token)],
  );
  const row = found.rows[0];
  if (!row || row.revokedAt) {
    return {
      error: jsonError('unauthenticated', 'Authentication required', 401),
    };
  }
  if (write && !apiKeyCanWrite([row.scope])) {
    return {
      error: jsonError('forbidden', 'API key cannot write ledger records', 403),
    };
  }
  if (!write && !apiKeyCanRead([row.scope])) {
    return {
      error: jsonError('forbidden', 'API key cannot read ledger records', 403),
    };
  }
  return { actor: { userId: row.ownerUserId, scope: row.scope } };
}
