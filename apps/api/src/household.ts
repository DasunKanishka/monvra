import { createHash, randomBytes } from 'node:crypto';
import {
  canCommentOnWorkspace,
  canDeleteHousehold,
  canManageWorkspaceMembers,
  canTransferWorkspaceOwnership,
  defaultInvitationExpiresAt,
  invitationIsAcceptable,
  workspaceRevisionMatches,
  type WorkspaceRole,
} from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { jsonError } from './errors.js';
import {
  ensurePersonalWorkspace,
  resolveWorkspaceAccess,
} from './workspace-access.js';

type SessionGate = (headers: Headers) => Promise<
  | {
      session: {
        user: { id: string; email?: string | null };
      };
    }
  | { error: Response }
>;

const householdCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const invitationCreateSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(['administrator', 'editor', 'viewer']),
});

const invitationAcceptSchema = z.object({
  token: z.string().trim().min(1),
});

const revisionSchema = z.object({
  revision: z.number().int().positive(),
});

const roleChangeSchema = z.object({
  role: z.enum(['administrator', 'editor', 'viewer']),
  revision: z.number().int().positive(),
});

const transferSchema = z.object({
  userId: z.string().min(1),
  revision: z.number().int().positive(),
});

const commentCreateSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function asIso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

async function loadHousehold(
  database: Pool,
  workspaceId: string,
): Promise<{
  id: string;
  kind: string;
  name: string;
  ownerUserId: string;
  revision: number;
} | null> {
  const result = await database.query<{
    id: string;
    kind: string;
    name: string;
    ownerUserId: string;
    revision: number;
  }>(
    `SELECT id, kind, name, "ownerUserId", revision
     FROM "workspace"
     WHERE id = $1`,
    [workspaceId],
  );
  return result.rows[0] ?? null;
}

async function membershipRole(
  database: Pool,
  workspaceId: string,
  userId: string,
): Promise<WorkspaceRole | null> {
  const result = await database.query<{ role: WorkspaceRole }>(
    `SELECT role FROM "workspace_membership"
     WHERE "workspaceId" = $1 AND "userId" = $2`,
    [workspaceId, userId],
  );
  return result.rows[0]?.role ?? null;
}

export async function loadHouseholdExport(database: Pool, userId: string) {
  await ensurePersonalWorkspace(database, userId);
  const memberships = await database.query(
    `SELECT m."workspaceId", m.role, m.revision, w.kind, w.name
     FROM "workspace_membership" m
     JOIN "workspace" w ON w.id = m."workspaceId"
     WHERE m."userId" = $1
     ORDER BY w.kind, w.name, m."workspaceId"`,
    [userId],
  );
  const comments = await database.query(
    `SELECT c.id, c."workspaceId", c."transactionId", c."authorUserId", c.body, c."createdAt"
     FROM "transaction_comment" c
     JOIN "workspace_membership" m ON m."workspaceId" = c."workspaceId"
     WHERE m."userId" = $1
     ORDER BY c."createdAt", c.id`,
    [userId],
  );
  return {
    memberships: memberships.rows,
    householdComments: comments.rows,
  };
}

export async function ownerHasHouseholdMembers(
  database: Pool,
  userId: string,
): Promise<boolean> {
  const result = await database.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM "workspace" w
     JOIN "workspace_membership" m ON m."workspaceId" = w.id
     WHERE w.kind = 'household'
       AND w."ownerUserId" = $1
       AND m."userId" <> $1`,
    [userId],
  );
  return Number(result.rows[0]?.count ?? 0) > 0;
}

export async function reassignHouseholdActor(
  database: Pool,
  userId: string,
): Promise<void> {
  const tables = [
    'ledger_account',
    'financial_account',
    'category',
    'journal_entry',
    'ledger_transaction',
    'reconciliation_session',
    'audit_event',
    'import_batch',
    'import_line',
    'import_mapping',
    'budget_period',
    'envelope',
    'budget_allocation',
    'envelope_transfer',
    'tag',
    'watchlist',
    'recurring_bill',
    'bill_occurrence',
    'savings_goal',
    'goal_contribution',
    'loan',
    'loan_payment',
    'investment_portfolio',
    'security',
    'security_price',
    'investment_transaction',
    'holding_lot',
    'benchmark_series',
    'benchmark_point',
    'business_profile',
    'business_account_link',
    'business_client',
    'business_invoice',
    'business_invoice_line',
    'mileage_record',
    'tax_rate_table',
    'tax_rate_band',
    'merchant',
    'merchant_alias',
    'categorisation_rule',
    'categorisation_rule_condition',
    'categorisation_rule_action',
    'transaction_merchant',
    'category_correction',
    'health_score_snapshot',
    'recurrence_dismissal',
    'card_payoff_term',
    'long_term_scenario',
  ];
  for (const table of tables) {
    await database.query(
      `UPDATE "${table}" AS row
       SET "userId" = w."ownerUserId"
       FROM "workspace" w
       WHERE row."workspaceId" = w.id
         AND w.kind = 'household'
         AND row."userId" = $1
         AND w."ownerUserId" <> $1`,
      [userId],
    );
  }
}

export function registerHouseholdRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
    production?: boolean | undefined;
  },
): void {
  const { database, requireEnrolledSession } = options;

  if (options.production) {
    for (const path of [
      '/api/households/:id/invitations',
      '/api/households/invitations/accept',
      '/api/households/:id/transfer',
    ]) {
      app.post(path, async (c) => {
        const gated = await gate(c.req.raw.headers);
        if ('error' in gated) return gated.error;
        return jsonError(
          'private_pilot',
          'Invitations and adding members are unavailable in this private pilot.',
          403,
        );
      });
    }
  }

  async function gate(headers: Headers) {
    const result = await requireEnrolledSession(headers);
    if ('error' in result) {
      return result;
    }
    if (!database) {
      return {
        error: jsonError('not_found', 'Households are unavailable', 404),
      };
    }
    await ensurePersonalWorkspace(database, result.session.user.id);
    return { session: result.session, database };
  }

  app.get('/api/workspaces', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const listed = await gated.database.query(
      `SELECT w.id, w.kind, w.name, w.revision, m.role
       FROM "workspace_membership" m
       JOIN "workspace" w ON w.id = m."workspaceId"
       WHERE m."userId" = $1
       ORDER BY w.kind, w.name, w.id`,
      [gated.session.user.id],
    );
    return c.json({ workspaces: listed.rows });
  });

  app.post('/api/households', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_household', 'Household is invalid', 400);
    }
    const parsed = householdCreateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_household', 'Household is invalid', 400);
    }
    const id = crypto.randomUUID();
    await gated.database.query(
      `INSERT INTO "workspace" (id, kind, name, "ownerUserId")
       VALUES ($1, 'household', $2, $3)`,
      [id, parsed.data.name, gated.session.user.id],
    );
    await gated.database.query(
      `INSERT INTO "workspace_membership" (id, "workspaceId", "userId", role)
       VALUES ($1, $2, $3, 'owner')`,
      [crypto.randomUUID(), id, gated.session.user.id],
    );
    return c.json({
      id,
      kind: 'household',
      name: parsed.data.name,
      role: 'owner',
      revision: 1,
    });
  });

  app.get('/api/households/:id', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const household = await loadHousehold(gated.database, c.req.param('id'));
    const role = household
      ? await membershipRole(
          gated.database,
          household.id,
          gated.session.user.id,
        )
      : null;
    if (!household || household.kind !== 'household' || !role) {
      return jsonError('not_found', 'Household is unavailable', 404);
    }
    const members = await gated.database.query(
      `SELECT m."userId", m.role, m.revision, u.email, u.name
       FROM "workspace_membership" m
       JOIN "user" u ON u.id = m."userId"
       WHERE m."workspaceId" = $1
       ORDER BY m.role, u.email`,
      [household.id],
    );
    const invitations = await gated.database.query(
      `SELECT id, "inviteeEmail", role, "expiresAt", "acceptedAt", "revokedAt", revision
       FROM "workspace_invitation"
       WHERE "workspaceId" = $1
       ORDER BY "createdAt"`,
      [household.id],
    );
    return c.json({
      id: household.id,
      name: household.name,
      revision: household.revision,
      role,
      members: members.rows,
      invitations: invitations.rows.map((row) => ({
        ...row,
        token: undefined,
      })),
    });
  });

  app.post('/api/households/:id/invitations', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const household = await loadHousehold(gated.database, c.req.param('id'));
    const role = household
      ? await membershipRole(
          gated.database,
          household.id,
          gated.session.user.id,
        )
      : null;
    if (!household || household.kind !== 'household' || !role) {
      return jsonError('not_found', 'Household is unavailable', 404);
    }
    if (!canManageWorkspaceMembers(role)) {
      return jsonError('forbidden', 'Invitation is not allowed', 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_invitation', 'Invitation is invalid', 400);
    }
    const parsed = invitationCreateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_invitation', 'Invitation is invalid', 400);
    }
    const token = randomBytes(24).toString('hex');
    const createdAt = new Date().toISOString();
    const expiresAt = defaultInvitationExpiresAt(createdAt);
    const id = crypto.randomUUID();
    await gated.database.query(
      `INSERT INTO "workspace_invitation"
        (id, "workspaceId", "inviteeEmail", role, "tokenHash", "expiresAt", "invitedByUserId")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        household.id,
        parsed.data.email.toLowerCase(),
        parsed.data.role,
        hashToken(token),
        expiresAt,
        gated.session.user.id,
      ],
    );
    return c.json({
      id,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      expiresAt,
      token,
      mailDelivered: false,
    });
  });

  app.post('/api/households/invitations/accept', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_invitation', 'Invitation is invalid', 400);
    }
    const parsed = invitationAcceptSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_invitation', 'Invitation is invalid', 400);
    }
    const invitation = await gated.database.query<{
      id: string;
      workspaceId: string;
      inviteeEmail: string;
      role: WorkspaceRole;
      expiresAt: Date | string;
      acceptedAt: Date | string | null;
      revokedAt: Date | string | null;
    }>(
      `SELECT id, "workspaceId", "inviteeEmail", role, "expiresAt", "acceptedAt", "revokedAt"
       FROM "workspace_invitation"
       WHERE "tokenHash" = $1`,
      [hashToken(parsed.data.token)],
    );
    const row = invitation.rows[0];
    if (
      !row ||
      !invitationIsAcceptable({
        expiresAt: asIso(row.expiresAt),
        acceptedAt: row.acceptedAt ? asIso(row.acceptedAt) : null,
        revokedAt: row.revokedAt ? asIso(row.revokedAt) : null,
        now: new Date().toISOString(),
      })
    ) {
      return jsonError('invalid_invitation', 'Invitation is invalid', 400);
    }
    const sessionEmail = gated.session.user.email;
    if (
      typeof sessionEmail !== 'string' ||
      row.inviteeEmail.toLowerCase() !== sessionEmail.toLowerCase()
    ) {
      return jsonError('forbidden', 'Invitation email does not match', 403);
    }
    await gated.database.query(
      `INSERT INTO "workspace_membership" (id, "workspaceId", "userId", role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT ("workspaceId", "userId") DO NOTHING`,
      [crypto.randomUUID(), row.workspaceId, gated.session.user.id, row.role],
    );
    await gated.database.query(
      `UPDATE "workspace_invitation"
       SET "acceptedAt" = CURRENT_TIMESTAMP, revision = revision + 1
       WHERE id = $1`,
      [row.id],
    );
    return c.json({
      workspaceId: row.workspaceId,
      role: row.role,
    });
  });

  app.post(
    '/api/households/:id/invitations/:invitationId/revoke',
    async (c) => {
      const gated = await gate(c.req.raw.headers);
      if ('error' in gated) {
        return gated.error;
      }
      const household = await loadHousehold(gated.database, c.req.param('id'));
      const role = household
        ? await membershipRole(
            gated.database,
            household.id,
            gated.session.user.id,
          )
        : null;
      if (!household || household.kind !== 'household' || !role) {
        return jsonError('not_found', 'Household is unavailable', 404);
      }
      if (!canManageWorkspaceMembers(role)) {
        return jsonError('forbidden', 'Invitation is not allowed', 403);
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return jsonError('invalid_invitation', 'Invitation is invalid', 400);
      }
      const parsed = revisionSchema.safeParse(body);
      if (!parsed.success) {
        return jsonError('invalid_invitation', 'Invitation is invalid', 400);
      }
      const invitation = await gated.database.query<{
        id: string;
        revision: number;
        expiresAt: Date | string;
        acceptedAt: Date | string | null;
        revokedAt: Date | string | null;
      }>(
        `SELECT id, revision, "expiresAt", "acceptedAt", "revokedAt"
       FROM "workspace_invitation"
       WHERE id = $1 AND "workspaceId" = $2`,
        [c.req.param('invitationId'), household.id],
      );
      const row = invitation.rows[0];
      if (!row) {
        return jsonError('not_found', 'Invitation is unavailable', 404);
      }
      if (
        !workspaceRevisionMatches({
          stored: row.revision,
          submitted: parsed.data.revision,
        })
      ) {
        return Response.json(
          {
            error: { code: 'conflict', message: 'Invitation changed' },
            current: row,
          },
          { status: 409 },
        );
      }
      await gated.database.query(
        `UPDATE "workspace_invitation"
       SET "revokedAt" = CURRENT_TIMESTAMP, revision = revision + 1
       WHERE id = $1`,
        [row.id],
      );
      return c.json({ ok: true });
    },
  );

  app.patch('/api/households/:id/members/:userId', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const household = await loadHousehold(gated.database, c.req.param('id'));
    const actorRole = household
      ? await membershipRole(
          gated.database,
          household.id,
          gated.session.user.id,
        )
      : null;
    if (!household || household.kind !== 'household' || !actorRole) {
      return jsonError('not_found', 'Household is unavailable', 404);
    }
    if (!canManageWorkspaceMembers(actorRole)) {
      return jsonError('forbidden', 'Role change is not allowed', 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_membership', 'Membership is invalid', 400);
    }
    const parsed = roleChangeSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_membership', 'Membership is invalid', 400);
    }
    const member = await gated.database.query<{
      role: WorkspaceRole;
      revision: number;
    }>(
      `SELECT role, revision FROM "workspace_membership"
       WHERE "workspaceId" = $1 AND "userId" = $2`,
      [household.id, c.req.param('userId')],
    );
    const row = member.rows[0];
    if (!row) {
      return jsonError('not_found', 'Member is unavailable', 404);
    }
    if (row.role === 'owner') {
      return jsonError('forbidden', 'Owner role cannot be changed here', 403);
    }
    if (
      !workspaceRevisionMatches({
        stored: row.revision,
        submitted: parsed.data.revision,
      })
    ) {
      return Response.json(
        {
          error: { code: 'conflict', message: 'Membership changed' },
          current: row,
        },
        { status: 409 },
      );
    }
    await gated.database.query(
      `UPDATE "workspace_membership"
       SET role = $1, revision = revision + 1
       WHERE "workspaceId" = $2 AND "userId" = $3`,
      [parsed.data.role, household.id, c.req.param('userId')],
    );
    return c.json({ ok: true, revision: row.revision + 1 });
  });

  app.post('/api/households/:id/transfer', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const household = await loadHousehold(gated.database, c.req.param('id'));
    const actorRole = household
      ? await membershipRole(
          gated.database,
          household.id,
          gated.session.user.id,
        )
      : null;
    if (!household || household.kind !== 'household' || !actorRole) {
      return jsonError('not_found', 'Household is unavailable', 404);
    }
    if (!canTransferWorkspaceOwnership(actorRole)) {
      return jsonError('forbidden', 'Ownership transfer is not allowed', 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_transfer', 'Transfer is invalid', 400);
    }
    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_transfer', 'Transfer is invalid', 400);
    }
    if (
      !workspaceRevisionMatches({
        stored: household.revision,
        submitted: parsed.data.revision,
      })
    ) {
      return Response.json(
        {
          error: { code: 'conflict', message: 'Household changed' },
          current: household,
        },
        { status: 409 },
      );
    }
    const nextOwner = await membershipRole(
      gated.database,
      household.id,
      parsed.data.userId,
    );
    if (!nextOwner) {
      return jsonError('invalid_transfer', 'Transfer is invalid', 400);
    }
    await gated.database.query(
      `UPDATE "workspace_membership"
       SET role = 'administrator', revision = revision + 1
       WHERE "workspaceId" = $1 AND "userId" = $2`,
      [household.id, gated.session.user.id],
    );
    await gated.database.query(
      `UPDATE "workspace_membership"
       SET role = 'owner', revision = revision + 1
       WHERE "workspaceId" = $1 AND "userId" = $2`,
      [household.id, parsed.data.userId],
    );
    await gated.database.query(
      `UPDATE "workspace"
       SET "ownerUserId" = $1, revision = revision + 1
       WHERE id = $2`,
      [parsed.data.userId, household.id],
    );
    return c.json({ ok: true, revision: household.revision + 1 });
  });

  app.delete('/api/households/:id/members/:userId', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const household = await loadHousehold(gated.database, c.req.param('id'));
    const actorRole = household
      ? await membershipRole(
          gated.database,
          household.id,
          gated.session.user.id,
        )
      : null;
    if (!household || household.kind !== 'household' || !actorRole) {
      return jsonError('not_found', 'Household is unavailable', 404);
    }
    const targetId = c.req.param('userId');
    const leavingSelf = targetId === gated.session.user.id;
    if (!leavingSelf && !canManageWorkspaceMembers(actorRole)) {
      return jsonError('forbidden', 'Member removal is not allowed', 403);
    }
    const targetRole = await membershipRole(
      gated.database,
      household.id,
      targetId,
    );
    if (!targetRole) {
      return jsonError('not_found', 'Member is unavailable', 404);
    }
    if (targetRole === 'owner') {
      return jsonError('forbidden', 'Owner cannot be removed', 403);
    }
    await gated.database.query(
      `DELETE FROM "workspace_membership"
       WHERE "workspaceId" = $1 AND "userId" = $2`,
      [household.id, targetId],
    );
    return c.json({ ok: true });
  });

  app.delete('/api/households/:id', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const household = await loadHousehold(gated.database, c.req.param('id'));
    const actorRole = household
      ? await membershipRole(
          gated.database,
          household.id,
          gated.session.user.id,
        )
      : null;
    if (!household || household.kind !== 'household' || !actorRole) {
      return jsonError('not_found', 'Household is unavailable', 404);
    }
    if (!canDeleteHousehold(actorRole)) {
      return jsonError('forbidden', 'Household deletion is not allowed', 403);
    }
    await gated.database.query('DELETE FROM "workspace" WHERE id = $1', [
      household.id,
    ]);
    return c.json({ ok: true });
  });

  app.get('/api/ledger/transactions/:id/comments', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const access = await resolveWorkspaceAccess(
      gated.database,
      c.req.raw.headers,
      gated.session.user.id,
    );
    if ('error' in access) {
      return access.error;
    }
    const transaction = await gated.database.query<{ id: string }>(
      `SELECT id FROM "ledger_transaction"
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), access.access.workspaceId],
    );
    if (!transaction.rows[0]) {
      return jsonError('not_found', 'Transaction is unavailable', 404);
    }
    const comments = await gated.database.query(
      `SELECT id, "authorUserId", body, "createdAt"
       FROM "transaction_comment"
       WHERE "transactionId" = $1 AND "workspaceId" = $2
       ORDER BY "createdAt", id`,
      [c.req.param('id'), access.access.workspaceId],
    );
    return c.json({ comments: comments.rows });
  });

  app.post('/api/ledger/transactions/:id/comments', async (c) => {
    const gated = await gate(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    const access = await resolveWorkspaceAccess(
      gated.database,
      c.req.raw.headers,
      gated.session.user.id,
      { write: true },
    );
    if ('error' in access) {
      return access.error;
    }
    if (!canCommentOnWorkspace(access.access.role)) {
      return jsonError('forbidden', 'Comment is not allowed', 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_comment', 'Comment is invalid', 400);
    }
    const parsed = commentCreateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_comment', 'Comment is invalid', 400);
    }
    const transaction = await gated.database.query<{ id: string }>(
      `SELECT id FROM "ledger_transaction"
       WHERE id = $1 AND "workspaceId" = $2`,
      [c.req.param('id'), access.access.workspaceId],
    );
    if (!transaction.rows[0]) {
      return jsonError('not_found', 'Transaction is unavailable', 404);
    }
    const id = crypto.randomUUID();
    await gated.database.query(
      `INSERT INTO "transaction_comment"
        (id, "workspaceId", "transactionId", "authorUserId", body)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        access.access.workspaceId,
        c.req.param('id'),
        gated.session.user.id,
        parsed.data.body,
      ],
    );
    return c.json({ id, body: parsed.data.body });
  });
}
