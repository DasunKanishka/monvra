import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import type { Pool } from 'pg';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  https: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({ lookup: mocks.lookup }));
vi.mock('node:https', () => ({ request: mocks.https }));

import { dispatchLedgerWebhooks, webhookTargetIsAllowed } from './webhooks.js';

const event = {
  eventType: 'transaction.posted' as const,
  transactionId: 'synthetic-transaction',
  workspaceId: 'synthetic-workspace',
};

function database(url: string) {
  const updates: unknown[][] = [];
  const query = vi.fn(async (sql: string, values: unknown[] = []) => {
    if (sql.includes('FROM "webhook_endpoint"')) {
      return {
        rows: [
          {
            id: 'endpoint',
            url,
            signingSecret: 'synthetic-secret',
            eventTypes: '["transaction.posted"]',
          },
        ],
      };
    }
    if (sql.includes('UPDATE "webhook_event"')) updates.push(values);
    return { rows: [] };
  });
  return { pool: { query } as unknown as Pool, updates };
}

beforeEach(() => {
  mocks.lookup.mockReset();
  mocks.https.mockReset();
  mocks.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each([
  'https://127.0.0.1/hook',
  'https://localhost/hook',
  'https://10.0.0.1/hook',
  'https://169.254.169.254/hook',
  'https://100.100.100.200/hook',
  'https://[::1]/hook',
  'https://[::ffff:127.0.0.1]/hook',
  'https://[::ffff:169.254.169.254]/hook',
  'https://[fd00:ec2::254]/hook',
  'https://[fe80::1]/hook',
  'https://[64:ff9b::a00:1]/hook',
  'https://metadata.google.internal./hook',
])('production refuses unsafe webhook destination %s', async (url) => {
  expect(await webhookTargetIsAllowed(url, false)).toBe(false);
});

test('production refuses a hostname when any resolved address is private', async () => {
  mocks.lookup.mockResolvedValue([
    { address: '93.184.216.34', family: 4 },
    { address: '192.168.1.2', family: 4 },
  ]);
  const db = database('https://hooks.example.com/hook');
  await dispatchLedgerWebhooks(db.pool, 'user', event, false);
  expect(mocks.https).not.toHaveBeenCalled();
  expect(db.updates).toHaveLength(3);
  expect(db.updates.every((row) => row[2] === null)).toBe(true);
});

test('Node connects to the checked address without resolving the hostname again', async () => {
  const connected: string[] = [];
  mocks.lookup
    .mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }])
    .mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
  mocks.https.mockImplementation((url, options, callback) => {
    const request = Object.assign(new EventEmitter(), {
      end() {
        options.lookup(
          url.hostname,
          { all: true },
          (_error: unknown, addresses: Array<{ address: string }>) => {
            connected.push(...addresses.map((entry) => entry.address));
          },
        );
        const response = Object.assign(new EventEmitter(), {
          statusCode: 204,
          headers: {},
          destroy() {},
        });
        queueMicrotask(() => callback(response));
      },
      destroy(error?: Error) {
        if (error) request.emit('error', error);
      },
    });
    return request;
  });

  const db = database('https://hooks.example.com/hook');
  await dispatchLedgerWebhooks(db.pool, 'user', event, false);
  expect(connected).toEqual(['93.184.216.34']);
  expect(mocks.lookup).toHaveBeenCalledTimes(1);
  expect(String(mocks.https.mock.calls[0]![0])).toBe(
    'https://hooks.example.com/hook',
  );
  expect(db.updates[0]![2]).toBe(204);
});

test('Worker webhooks abort after five seconds', async () => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: unknown, init: RequestInit) => {
      const signal = init.signal!;
      signals.push(signal);
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason));
      });
    }),
  );
  const db = database('https://hooks.example.com/hook');
  const delivery = dispatchLedgerWebhooks(db.pool, 'user', event, false, {
    cloudflareWorker: true,
  });
  await vi.advanceTimersByTimeAsync(4999);
  expect(signals).toHaveLength(1);
  expect(signals[0]!.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(signals[0]!.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(10000);
  await delivery;
  expect(db.updates).toHaveLength(3);
  expect(db.updates.every((row) => row[2] === null)).toBe(true);
});

test('DNS resolution is included in the webhook timeout', async () => {
  vi.useFakeTimers();
  mocks.lookup.mockImplementation(() => new Promise(() => {}));
  const result = webhookTargetIsAllowed(
    'https://hooks.example.com/hook',
    false,
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(await result).toBe(false);
});

test('development webhook delivers to a local hostname', async () => {
  mocks.lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
  const hosts: Array<string | undefined> = [];
  const server = createServer((request, response) => {
    hosts.push(request.headers.host);
    request.resume();
    response.writeHead(200);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No address');
    const db = database(`http://localhost:${address.port}/hook`);
    await dispatchLedgerWebhooks(db.pool, 'user', event, true);
    expect(hosts).toEqual([`localhost:${address.port}`]);
    expect(db.updates[0]![2]).toBe(200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
