import { createHmac, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { webhookRedirectIsAllowed, webhookUrlIsAllowed } from '@monvra/domain';
import type { Pool } from 'pg';

export type LedgerWebhookEvent = {
  eventType: 'transaction.posted' | 'transaction.reversed';
  transactionId: string;
  workspaceId: string;
};

export function createWebhookSecret(): string {
  return randomBytes(24).toString('hex');
}

export function signWebhookBody(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

export async function webhookTargetIsAllowed(
  url: string,
  allowLoopbackHttp: boolean,
): Promise<boolean> {
  if (!webhookUrlIsAllowed({ url, allowLoopbackHttp })) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  try {
    const records = await lookup(parsed.hostname, { all: true });
    return records.every((record) =>
      webhookUrlIsAllowed({
        url: `${parsed.protocol}//${record.address.includes(':') ? `[${record.address}]` : record.address}${parsed.port ? `:${parsed.port}` : ''}${parsed.pathname}`,
        allowLoopbackHttp,
      }),
    );
  } catch {
    return false;
  }
}

export async function dispatchLedgerWebhooks(
  database: Pool,
  userId: string,
  event: LedgerWebhookEvent,
  allowLoopbackHttp: boolean,
): Promise<void> {
  const endpoints = await database.query<{
    id: string;
    url: string;
    signingSecret: string;
    eventTypes: string;
  }>(
    `SELECT id, url, "signingSecret", "eventTypes"
     FROM "webhook_endpoint"
     WHERE "ownerUserId" = $1 AND "disabledAt" IS NULL`,
    [userId],
  );

  for (const endpoint of endpoints.rows) {
    const subscribed = parseEventTypes(endpoint.eventTypes);
    if (!subscribed.includes(event.eventType)) {
      continue;
    }
    const payload = JSON.stringify(event);
    const eventId = `webhook-event-${randomBytes(8).toString('hex')}`;
    await database.query(
      `INSERT INTO "webhook_event" (id, "endpointId", "eventType", payload, "attemptCount")
       VALUES ($1, $2, $3, $4, 0)`,
      [eventId, endpoint.id, event.eventType, payload],
    );
    await deliverWebhookEvent(database, {
      eventId,
      url: endpoint.url,
      secret: endpoint.signingSecret,
      payload,
      allowLoopbackHttp,
    });
  }
}

async function deliverWebhookEvent(
  database: Pool,
  input: {
    eventId: string;
    url: string;
    secret: string;
    payload: string;
    allowLoopbackHttp: boolean;
  },
): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const result = await postSignedWebhook(input);
    await database.query(
      `UPDATE "webhook_event"
       SET "attemptCount" = $2, "lastStatus" = $3, "nextRetryAt" = $4
       WHERE id = $1`,
      [
        input.eventId,
        attempt,
        result.status,
        result.ok ? null : new Date(Date.now() + 60_000).toISOString(),
      ],
    );
    if (result.ok) {
      return;
    }
  }
}

async function postSignedWebhook(input: {
  url: string;
  secret: string;
  payload: string;
  allowLoopbackHttp: boolean;
}): Promise<{ ok: boolean; status: number | null }> {
  if (!(await webhookTargetIsAllowed(input.url, input.allowLoopbackHttp))) {
    return { ok: false, status: null };
  }
  try {
    const response = await fetch(input.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-monvra-signature': signWebhookBody(input.secret, input.payload),
      },
      body: input.payload,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (
        !location ||
        !webhookRedirectIsAllowed({
          url: new URL(location, input.url).toString(),
          allowLoopbackHttp: input.allowLoopbackHttp,
        })
      ) {
        return { ok: false, status: response.status };
      }
    }
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
    };
  } catch {
    return { ok: false, status: null };
  }
}

function parseEventTypes(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}
