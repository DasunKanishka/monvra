import { randomBytes } from 'node:crypto';
import type { ApiKeyScope } from '@monvra/domain';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import { hashApiKey } from './api-key-auth.js';
import { jsonError } from './errors.js';
import { createWebhookSecret, webhookTargetIsAllowed } from './webhooks.js';

type SessionGate = (headers: Headers) => Promise<
  | {
      session: {
        user: { id: string };
      };
    }
  | { error: Response }
>;

const keyCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  scope: z.enum(['ledger:read', 'ledger:write']),
});

const webhookCreateSchema = z.object({
  url: z.string().trim().min(1).max(500),
  eventTypes: z
    .array(z.enum(['transaction.posted', 'transaction.reversed']))
    .min(1),
});

function asIso(value: Date | string | null): string | null {
  if (value === null) {
    return null;
  }
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

export async function loadDeveloperPlatformExport(
  database: Pool,
  userId: string,
): Promise<{
  apiKeys: Array<{
    id: string;
    name: string;
    prefix: string;
    scope: string;
    createdAt: string;
    revokedAt: string | null;
  }>;
  webhooks: Array<{
    id: string;
    url: string;
    eventTypes: string[];
    createdAt: string;
    disabledAt: string | null;
  }>;
}> {
  const keys = await database.query<{
    id: string;
    name: string;
    prefix: string;
    scope: string;
    createdAt: Date | string;
    revokedAt: Date | string | null;
  }>(
    `SELECT id, name, prefix, scope, "createdAt", "revokedAt"
     FROM "api_key"
     WHERE "ownerUserId" = $1
     ORDER BY "createdAt"`,
    [userId],
  );
  const webhooks = await database.query<{
    id: string;
    url: string;
    eventTypes: string;
    createdAt: Date | string;
    disabledAt: Date | string | null;
  }>(
    `SELECT id, url, "eventTypes", "createdAt", "disabledAt"
     FROM "webhook_endpoint"
     WHERE "ownerUserId" = $1
     ORDER BY "createdAt"`,
    [userId],
  );
  return {
    apiKeys: keys.rows.map((row) => ({
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      scope: row.scope,
      createdAt: asIso(row.createdAt)!,
      revokedAt: asIso(row.revokedAt),
    })),
    webhooks: webhooks.rows.map((row) => ({
      id: row.id,
      url: row.url,
      eventTypes: JSON.parse(row.eventTypes) as string[],
      createdAt: asIso(row.createdAt)!,
      disabledAt: asIso(row.disabledAt),
    })),
  };
}

export function registerDeveloperPlatformRoutes(
  app: Hono,
  options: {
    database?: Pool | undefined;
    requireEnrolledSession: SessionGate;
    allowLoopbackHttp: boolean;
  },
): void {
  const { database, requireEnrolledSession, allowLoopbackHttp } = options;

  app.get('/api/developer-platform/keys', async (c) => {
    const gated = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    if (!database) {
      return jsonError('not_found', 'API keys are unavailable', 404);
    }
    const exported = await loadDeveloperPlatformExport(
      database,
      gated.session.user.id,
    );
    return c.json({ keys: exported.apiKeys });
  });

  app.post('/api/developer-platform/keys', async (c) => {
    const gated = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_key', 'API key is invalid', 400);
    }
    const parsed = keyCreateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_key', 'API key is invalid', 400);
    }
    if (!database) {
      return jsonError('not_found', 'API keys are unavailable', 404);
    }
    const token = `mvk_${randomBytes(24).toString('hex')}`;
    const prefix = token.slice(0, 12);
    const id = `api-key-${randomBytes(8).toString('hex')}`;
    await database.query(
      `INSERT INTO "api_key" (id, "ownerUserId", name, prefix, "keyHash", scope)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        gated.session.user.id,
        parsed.data.name,
        prefix,
        hashApiKey(token),
        parsed.data.scope,
      ],
    );
    return c.json({
      id,
      name: parsed.data.name,
      prefix,
      scope: parsed.data.scope as ApiKeyScope,
      token,
      createdAt: new Date().toISOString(),
      revokedAt: null,
    });
  });

  app.post('/api/developer-platform/keys/:id/revoke', async (c) => {
    const gated = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    if (!database) {
      return jsonError('not_found', 'API keys are unavailable', 404);
    }
    const updated = await database.query(
      `UPDATE "api_key"
       SET "revokedAt" = CURRENT_TIMESTAMP
       WHERE id = $1 AND "ownerUserId" = $2 AND "revokedAt" IS NULL`,
      [c.req.param('id'), gated.session.user.id],
    );
    if (updated.rowCount !== 1) {
      return jsonError('not_found', 'API key is unavailable', 404);
    }
    return c.json({ id: c.req.param('id'), revoked: true });
  });

  app.get('/api/developer-platform/webhooks', async (c) => {
    const gated = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    if (!database) {
      return jsonError('not_found', 'Webhooks are unavailable', 404);
    }
    const exported = await loadDeveloperPlatformExport(
      database,
      gated.session.user.id,
    );
    return c.json({ webhooks: exported.webhooks });
  });

  app.post('/api/developer-platform/webhooks', async (c) => {
    const gated = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return jsonError('invalid_webhook', 'Webhook is invalid', 400);
    }
    const parsed = webhookCreateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError('invalid_webhook', 'Webhook is invalid', 400);
    }
    if (!(await webhookTargetIsAllowed(parsed.data.url, allowLoopbackHttp))) {
      return jsonError('invalid_webhook', 'Webhook URL is not allowed', 400);
    }
    if (!database) {
      return jsonError('not_found', 'Webhooks are unavailable', 404);
    }
    const id = `webhook-${randomBytes(8).toString('hex')}`;
    const signingSecret = createWebhookSecret();
    await database.query(
      `INSERT INTO "webhook_endpoint" (id, "ownerUserId", url, "signingSecret", "eventTypes")
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        gated.session.user.id,
        parsed.data.url,
        signingSecret,
        JSON.stringify(parsed.data.eventTypes),
      ],
    );
    return c.json({
      id,
      url: parsed.data.url,
      eventTypes: parsed.data.eventTypes,
      signingSecret,
      createdAt: new Date().toISOString(),
      disabledAt: null,
    });
  });

  app.post('/api/developer-platform/webhooks/:id/disable', async (c) => {
    const gated = await requireEnrolledSession(c.req.raw.headers);
    if ('error' in gated) {
      return gated.error;
    }
    if (!database) {
      return jsonError('not_found', 'Webhooks are unavailable', 404);
    }
    const updated = await database.query(
      `UPDATE "webhook_endpoint"
       SET "disabledAt" = CURRENT_TIMESTAMP
       WHERE id = $1 AND "ownerUserId" = $2 AND "disabledAt" IS NULL`,
      [c.req.param('id'), gated.session.user.id],
    );
    if (updated.rowCount !== 1) {
      return jsonError('not_found', 'Webhook is unavailable', 404);
    }
    return c.json({ id: c.req.param('id'), disabled: true });
  });
}
