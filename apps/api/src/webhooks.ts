import { createHmac, randomBytes } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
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

const WEBHOOK_TIMEOUT_MS = 5000;

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}

function startDeadline() {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error('Webhook request timed out')),
    WEBHOOK_TIMEOUT_MS,
  );
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

async function resolveWebhookTarget(
  url: string,
  allowLoopbackHttp: boolean,
  signal: AbortSignal,
): Promise<LookupAddress[] | null> {
  if (!webhookUrlIsAllowed({ url, allowLoopbackHttp })) return null;
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    const records = await abortable(lookup(hostname, { all: true }), signal);
    if (records.length === 0) return null;
    const allowed = records.every((record) =>
      webhookUrlIsAllowed({
        url: `${parsed.protocol}//${record.address.includes(':') ? `[${record.address}]` : record.address}${parsed.port ? `:${parsed.port}` : ''}${parsed.pathname}`,
        allowLoopbackHttp,
      }),
    );
    return allowed ? records : null;
  } catch {
    return null;
  }
}

export async function webhookTargetIsAllowed(
  url: string,
  allowLoopbackHttp: boolean,
): Promise<boolean> {
  const deadline = startDeadline();
  try {
    return (
      (await resolveWebhookTarget(url, allowLoopbackHttp, deadline.signal)) !==
      null
    );
  } finally {
    deadline.clear();
  }
}

export async function dispatchLedgerWebhooks(
  database: Pool,
  userId: string,
  event: LedgerWebhookEvent,
  allowLoopbackHttp: boolean,
  options: { cloudflareWorker?: boolean } = {},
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
      cloudflareWorker: Boolean(options.cloudflareWorker),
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
    cloudflareWorker: boolean;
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

function postPinned(
  url: URL,
  records: LookupAddress[],
  headers: Record<string, string>,
  payload: string,
  signal: AbortSignal,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
      if (options.all) callback(null, records);
      else callback(null, records[0]!.address, records[0]!.family);
    };
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const outgoing = request(
      url,
      {
        method: 'POST',
        headers: {
          ...headers,
          'content-length': String(Buffer.byteLength(payload)),
        },
        lookup: pinnedLookup,
        // A fresh connection ensures the checked address is used.
        agent: false,
        signal,
      },
      (response) => {
        resolve(response.statusCode ?? 0);
        response.destroy();
      },
    );
    outgoing.on('error', reject);
    outgoing.end(payload);
  });
}

async function postSignedWebhook(input: {
  url: string;
  secret: string;
  payload: string;
  allowLoopbackHttp: boolean;
  cloudflareWorker: boolean;
}): Promise<{ ok: boolean; status: number | null }> {
  const deadline = startDeadline();
  try {
    const records = await resolveWebhookTarget(
      input.url,
      input.allowLoopbackHttp,
      deadline.signal,
    );
    if (!records) return { ok: false, status: null };
    const headers = {
      'content-type': 'application/json',
      'x-monvra-signature': signWebhookBody(input.secret, input.payload),
    };
    let status: number;
    let location: string | null = null;
    if (input.cloudflareWorker) {
      const response = await abortable(
        fetch(input.url, {
          method: 'POST',
          headers,
          body: input.payload,
          redirect: 'manual',
          signal: deadline.signal,
        }),
        deadline.signal,
      );
      status = response.status;
      location = response.headers.get('location');
      void response.body?.cancel().catch(() => {});
    } else {
      status = await abortable(
        postPinned(
          new URL(input.url),
          records,
          headers,
          input.payload,
          deadline.signal,
        ),
        deadline.signal,
      );
    }
    if (status >= 300 && status < 400) {
      if (
        !location ||
        !webhookRedirectIsAllowed({
          url: new URL(location, input.url).toString(),
          allowLoopbackHttp: input.allowLoopbackHttp,
        })
      ) {
        return { ok: false, status };
      }
    }
    return {
      ok: status >= 200 && status < 300,
      status,
    };
  } catch {
    return { ok: false, status: null };
  } finally {
    deadline.clear();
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
