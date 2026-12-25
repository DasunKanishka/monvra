import { canWriteWorkspaceRecords, type WorkspaceRole } from '@monvra/domain';
import type { Pool } from 'pg';
import { jsonError } from './errors.js';

export const WORKSPACE_HEADER = 'x-monvra-workspace';

export type WorkspaceAccess = {
  userId: string;
  workspaceId: string;
  role: WorkspaceRole;
  kind: 'personal' | 'household';
};

type Queryable = {
  query: Pool['query'];
};

export function personalWorkspaceId(userId: string): string {
  return `personal-${userId}`;
}

export async function ensurePersonalWorkspace(
  database: Queryable,
  userId: string,
): Promise<string> {
  const workspaceId = personalWorkspaceId(userId);
  await database.query(
    `INSERT INTO "workspace" (id, kind, name, "ownerUserId")
     VALUES ($1, 'personal', 'Personal', $2)
     ON CONFLICT DO NOTHING`,
    [workspaceId, userId],
  );
  await database.query(
    `INSERT INTO "workspace_membership" (id, "workspaceId", "userId", role)
     VALUES ($1, $2, $3, 'owner')
     ON CONFLICT DO NOTHING`,
    [`membership-${workspaceId}-${userId}`, workspaceId, userId],
  );
  return workspaceId;
}

export async function resolveWorkspaceAccess(
  database: Pool,
  headers: Headers,
  userId: string,
  options: { write?: boolean } = {},
): Promise<{ access: WorkspaceAccess } | { error: Response }> {
  const personalId = await ensurePersonalWorkspace(database, userId);
  const requested = headers.get(WORKSPACE_HEADER)?.trim() || personalId;
  const membership = await database.query<{
    workspaceId: string;
    role: WorkspaceRole;
    kind: 'personal' | 'household';
  }>(
    `SELECT m."workspaceId", m.role, w.kind
     FROM "workspace_membership" m
     JOIN "workspace" w ON w.id = m."workspaceId"
     WHERE m."workspaceId" = $1 AND m."userId" = $2`,
    [requested, userId],
  );
  const row = membership.rows[0];
  if (!row) {
    return {
      error: jsonError('forbidden', 'Workspace is unavailable', 403),
    };
  }
  if (options.write && !canWriteWorkspaceRecords(row.role)) {
    return {
      error: jsonError('forbidden', 'Workspace write is not allowed', 403),
    };
  }
  return {
    access: {
      userId,
      workspaceId: row.workspaceId,
      role: row.role,
      kind: row.kind,
    },
  };
}

export async function requireWorkspaceAccess(
  database: Pool | undefined,
  headers: Headers,
  userId: string,
  unavailable: Response,
  write = false,
): Promise<{ access: WorkspaceAccess } | { error: Response }> {
  if (!database) {
    return { error: unavailable };
  }
  return resolveWorkspaceAccess(database, headers, userId, { write });
}

export async function workspaceIdForActor(
  database: Queryable,
  userId: string,
  workspaceId?: string,
): Promise<string> {
  if (workspaceId) {
    return workspaceId;
  }
  return ensurePersonalWorkspace(database, userId);
}
