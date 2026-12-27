import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const secret = 'test-only-better-auth-secret-value';
const origin = 'http://127.0.0.1:5173';
const password = 'correct-horse-battery';
const pool = new Pool({ connectionString: databaseUrl });

beforeAll(async () => {
  await migratePostgres(pool);
  await pool.query('DELETE FROM "rateLimit"');
});

afterAll(async () => {
  await pool.end();
});

function createTestApp() {
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    secureCookies: false,
    rateLimit: false,
  });
  return createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
  });
}

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';', 1)[0])
    .filter((cookie): cookie is string => {
      if (!cookie) {
        return false;
      }
      const value = cookie.split('=', 2)[1];
      return Boolean(value);
    })
    .join('; ');
}

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.replace(/=+$/g, '').toUpperCase();
  let bits = '';
  for (const character of cleaned) {
    const value = alphabet.indexOf(character);
    if (value === -1) {
      throw new Error('Invalid base32 secret');
    }
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes = bits.match(/.{8}/g)?.map((chunk) => Number.parseInt(chunk, 2));
  return Buffer.from(bytes ?? []);
}

function totpCode(secretBase32: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', decodeBase32(secretBase32))
    .update(buffer)
    .digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

function todayOn(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
  }).format(new Date());
}

async function signUp(
  app: ReturnType<typeof createTestApp>,
  email: string,
): Promise<Response> {
  return app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      email,
      password,
    }),
  });
}

async function enrollTotp(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<string> {
  const enabled = await app.request('/api/auth/two-factor/enable', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ password, method: 'totp' }),
  });
  expect(enabled.status).toBe(200);
  const enrollment = (await enabled.json()) as { totpURI?: string };
  const secretMatch = enrollment.totpURI?.match(/secret=([^&]+)/i);
  expect(secretMatch?.[1]).toBeTruthy();
  const verified = await app.request('/api/auth/two-factor/verify-totp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(enabled) || cookies,
    },
    body: JSON.stringify({ code: totpCode(secretMatch![1]!) }),
  });
  expect(verified.status).toBe(200);
  return cookieHeader(verified) || cookies;
}

async function enrolledCookies(
  app: ReturnType<typeof createTestApp>,
  email: string,
): Promise<string> {
  const registered = await signUp(app, email);
  expect(registered.status).toBe(200);
  return enrollTotp(app, cookieHeader(registered));
}

async function openCashBook(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<{ accountId: string }> {
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Cash', kind: 'cash', currency: 'LKR' }),
  });
  expect(account.status).toBe(200);
  return { accountId: ((await account.json()) as { id: string }).id };
}

async function createKey(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  scope: 'ledger:read' | 'ledger:write',
): Promise<{ id: string; token: string; prefix: string }> {
  const created = await app.request('/api/developer-platform/keys', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: `${scope} key`, scope }),
  });
  expect(created.status).toBe(200);
  return (await created.json()) as {
    id: string;
    token: string;
    prefix: string;
  };
}

test('unauthenticated developer-platform requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/developer-platform/keys');
  const created = await app.request('/api/developer-platform/keys', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ name: 'Read', scope: 'ledger:read' }),
  });
  const accounts = await app.request('/api/v1/ledger/accounts');

  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
  expect(accounts.status).toBe(401);
});

test('password-only sessions cannot manage API keys', async () => {
  const app = createTestApp();
  const registered = await signUp(
    app,
    `devplat-totp-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/developer-platform/keys', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('an enrolled user can create, list, and revoke a hashed API key', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-keys-${Date.now()}@example.com`,
  );
  const created = await createKey(app, cookies, 'ledger:read');
  expect(created.token.startsWith(created.prefix)).toBe(true);

  const listed = await app.request('/api/developer-platform/keys', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as {
    keys: Array<Record<string, unknown>>;
  };
  expect(payload.keys).toHaveLength(1);
  expect(payload.keys[0]).toMatchObject({
    id: created.id,
    prefix: created.prefix,
    scope: 'ledger:read',
    revokedAt: null,
  });
  expect(JSON.stringify(payload)).not.toContain(created.token);
  expect(JSON.stringify(payload)).not.toMatch(/keyHash/i);

  const revoked = await app.request(
    `/api/developer-platform/keys/${created.id}/revoke`,
    {
      method: 'POST',
      headers: { origin, cookie: cookies },
    },
  );
  expect(revoked.status).toBe(200);

  const after = await app.request('/api/v1/ledger/accounts', {
    headers: { authorization: `Bearer ${created.token}` },
  });
  expect(after.status).toBe(401);

  const listedAfter = await app.request('/api/developer-platform/keys', {
    headers: { origin, cookie: cookies },
  });
  expect(listedAfter.status).toBe(200);
  const afterPayload = (await listedAfter.json()) as {
    keys: Array<{ id: string; revokedAt: string | null }>;
  };
  expect(afterPayload.keys).toHaveLength(1);
  expect(afterPayload.keys[0]?.id).toBe(created.id);
  expect(afterPayload.keys[0]?.revokedAt).toBeTruthy();
});

test('a session cookie cannot authenticate public V1 ledger reads', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-cookie-${Date.now()}@example.com`,
  );
  const accounts = await app.request('/api/v1/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  expect(accounts.status).toBe(401);
});

test('a read key can list accounts and cannot post', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-read-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);
  const key = await createKey(app, cookies, 'ledger:read');

  const listed = await app.request('/api/v1/ledger/accounts', {
    headers: { authorization: `Bearer ${key.token}` },
  });
  expect(listed.status).toBe(200);
  const accounts = (await listed.json()) as {
    accounts: Array<{ id: string; balanceMinor: number }>;
  };
  expect(accounts.accounts[0]?.id).toBe(book.accountId);
  expect(accounts.accounts[0]?.balanceMinor).toBe(0);

  const categories = await app.request('/api/v1/ledger/categories', {
    headers: { authorization: `Bearer ${key.token}` },
  });
  const transactions = await app.request('/api/v1/ledger/transactions', {
    headers: { authorization: `Bearer ${key.token}` },
  });
  expect(categories.status).toBe(200);
  expect(transactions.status).toBe(200);
  expect(await transactions.json()).toEqual({ transactions: [] });

  const posted = await app.request('/api/v1/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${key.token}`,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: book.accountId,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    }),
  });
  expect(posted.status).toBe(403);
});

test('a write key can post an LKR expense through the existing ledger path', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-write-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);
  const key = await createKey(app, cookies, 'ledger:write');

  const posted = await app.request('/api/v1/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${key.token}`,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: book.accountId,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    }),
  });
  expect(posted.status).toBe(200);

  const sessionAccounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const publicAccounts = await app.request('/api/v1/ledger/accounts', {
    headers: { authorization: `Bearer ${key.token}` },
  });
  const sessionBody = (await sessionAccounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  const publicBody = (await publicAccounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(sessionBody.accounts[0]?.balanceMinor).toBe(-1500);
  expect(publicBody.accounts[0]?.balanceMinor).toBe(-1500);
});

test('a key cannot read another user personal books', async () => {
  const app = createTestApp();
  const ownerCookies = await enrolledCookies(
    app,
    `devplat-owner-${Date.now()}@example.com`,
  );
  const otherCookies = await enrolledCookies(
    app,
    `devplat-other-${Date.now()}@example.com`,
  );
  await openCashBook(app, ownerCookies);
  const otherKey = await createKey(app, otherCookies, 'ledger:read');
  const listed = await app.request('/api/v1/ledger/accounts', {
    headers: { authorization: `Bearer ${otherKey.token}` },
  });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({ accounts: [] });
});

test('versioned OpenAPI docs contain no secrets or financial records', async () => {
  const app = createTestApp();
  const docs = await app.request('/api/v1/openapi.json');
  expect(docs.status).toBe(200);
  const body = (await docs.json()) as {
    openapi?: string;
    paths?: Record<string, unknown>;
  };
  expect(body.openapi).toMatch(/^3\./);
  expect(body.paths?.['/api/v1/ledger/accounts']).toBeTruthy();
  expect(JSON.stringify(body)).not.toMatch(/signingSecret|keyHash|Bearer /);
});

test('account export includes key metadata without hashes or secrets', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-export-${Date.now()}@example.com`,
  );
  const key = await createKey(app, cookies, 'ledger:read');
  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    apiKeys: Array<{ prefix: string }>;
  };
  expect(payload.apiKeys[0]?.prefix).toBe(key.prefix);
  expect(JSON.stringify(payload)).not.toContain(key.token);
  expect(JSON.stringify(payload)).not.toMatch(/keyHash|signingSecret/);
});

test('a local webhook delivery is HMAC-signed after a posted expense', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-hook-${Date.now()}@example.com`,
  );
  const book = await openCashBook(app, cookies);
  const received: Array<{ body: string; signature: string | undefined }> = [];

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => {
      chunks.push(chunk as Buffer);
    });
    request.on('end', () => {
      received.push({
        body: Buffer.concat(chunks).toString('utf8'),
        signature: request.headers['x-monvra-signature'] as string | undefined,
      });
      response.writeHead(200);
      response.end('ok');
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Webhook test server did not bind');
  }

  try {
    const created = await app.request('/api/developer-platform/webhooks', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        url: `http://127.0.0.1:${address.port}/hook`,
        eventTypes: ['transaction.posted'],
      }),
    });
    expect(created.status).toBe(200);
    const webhook = (await created.json()) as { signingSecret: string };
    expect(webhook.signingSecret.length).toBeGreaterThan(10);

    const listed = await app.request('/api/developer-platform/webhooks', {
      headers: { origin, cookie: cookies },
    });
    expect(JSON.stringify(await listed.json())).not.toContain(
      webhook.signingSecret,
    );

    const posted = await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        date: todayOn(),
        kind: 'expense',
        accountId: book.accountId,
        amountMinor: 1500,
        currency: 'LKR',
        payee: 'Market',
      }),
    });
    expect(posted.status).toBe(200);

    expect(received).toHaveLength(1);
    const expected = createHmac('sha256', webhook.signingSecret)
      .update(received[0]!.body)
      .digest('hex');
    expect(received[0]?.signature).toBe(`sha256=${expected}`);
    expect(received[0]?.body).toContain('transaction.posted');
    expect(received[0]?.body).not.toContain('Market');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('a viewer write key cannot post household records', async () => {
  const app = createTestApp();
  const ownerEmail = `devplat-hh-owner-${Date.now()}@example.com`;
  const viewerEmail = `devplat-hh-viewer-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home books' }),
  });
  expect(created.status).toBe(200);
  const household = (await created.json()) as { id: string };
  const invited = await app.request(
    `/api/households/${household.id}/invitations`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: ownerCookies,
      },
      body: JSON.stringify({ email: viewerEmail, role: 'viewer' }),
    },
  );
  expect(invited.status).toBe(200);
  const invitation = (await invited.json()) as { token: string };
  const accepted = await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: viewerCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  expect(accepted.status).toBe(200);

  const ownerAccount = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify({ name: 'Home cash', kind: 'cash', currency: 'LKR' }),
  });
  expect(ownerAccount.status).toBe(200);
  const accountId = ((await ownerAccount.json()) as { id: string }).id;
  const viewerKey = await createKey(app, viewerCookies, 'ledger:write');

  const posted = await app.request('/api/v1/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${viewerKey.token}`,
      'x-monvra-workspace': household.id,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    }),
  });
  expect(posted.status).toBe(403);

  const strangerCookies = await enrolledCookies(
    app,
    `devplat-hh-stranger-${Date.now()}@example.com`,
  );
  const strangerKey = await createKey(app, strangerCookies, 'ledger:read');
  const leaked = await app.request('/api/v1/ledger/accounts', {
    headers: {
      authorization: `Bearer ${strangerKey.token}`,
      'x-monvra-workspace': household.id,
    },
  });
  expect(leaked.status).toBe(403);
});

test('a failed webhook delivery is recorded and retried without a second journal', async () => {
  const app = createTestApp();
  const email = `devplat-retry-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const book = await openCashBook(app, cookies);
  let attempts = 0;

  const server = createServer((_request, response) => {
    attempts += 1;
    response.writeHead(500);
    response.end('fail');
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Webhook retry server did not bind');
  }

  try {
    const created = await app.request('/api/developer-platform/webhooks', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        url: `http://127.0.0.1:${address.port}/hook`,
        eventTypes: ['transaction.posted'],
      }),
    });
    expect(created.status).toBe(200);

    const posted = await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        date: todayOn(),
        kind: 'expense',
        accountId: book.accountId,
        amountMinor: 1500,
        currency: 'LKR',
        payee: 'Market',
      }),
    });
    expect(posted.status).toBe(200);
    expect(attempts).toBe(3);

    const owner = await pool.query<{ id: string }>(
      'SELECT id FROM "user" WHERE email = $1',
      [email],
    );
    const events = await pool.query<{
      attemptCount: number;
      lastStatus: number | null;
    }>(
      `SELECT e."attemptCount", e."lastStatus"
       FROM "webhook_event" e
       JOIN "webhook_endpoint" w ON w.id = e."endpointId"
       WHERE w."ownerUserId" = $1`,
      [owner.rows[0]?.id],
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]?.attemptCount).toBe(3);
    expect(events.rows[0]?.lastStatus).toBe(500);

    const accounts = await app.request('/api/ledger/accounts', {
      headers: { origin, cookie: cookies },
    });
    const body = (await accounts.json()) as {
      accounts: Array<{ balanceMinor: number }>;
    };
    expect(body.accounts[0]?.balanceMinor).toBe(-1500);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('account deletion removes that user keys and webhooks', async () => {
  const app = createTestApp();
  const email = `devplat-delete-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const key = await createKey(app, cookies, 'ledger:read');
  const webhookUrl = `http://127.0.0.1:9/hook-${Date.now()}`;
  const webhook = await app.request('/api/developer-platform/webhooks', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      url: webhookUrl,
      eventTypes: ['transaction.posted'],
    }),
  });
  expect(webhook.status).toBe(200);

  const deleted = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ password }),
  });
  expect(deleted.status).toBe(200);

  const remainingKeys = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM "api_key" WHERE prefix = $1',
    [key.prefix],
  );
  const remainingHooks = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM "webhook_endpoint"
     WHERE url = $1`,
    [webhookUrl],
  );
  expect(remainingKeys.rows[0]?.count).toBe('0');
  expect(remainingHooks.rows[0]?.count).toBe('0');
});

test('a private webhook URL is refused', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `devplat-ssrf-${Date.now()}@example.com`,
  );
  const created = await app.request('/api/developer-platform/webhooks', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      url: 'https://169.254.169.254/latest/meta-data',
      eventTypes: ['transaction.posted'],
    }),
  });
  expect(created.status).toBe(400);
});

test('a webhook dispatch error preserves the committed ledger transaction', async () => {
  const app = createTestApp();
  const email = `devplat-dispatch-${Date.now()}@example.com`;
  const cookies = await enrolledCookies(app, email);
  const book = await openCashBook(app, cookies);
  const original = pool.query.bind(pool);
  const query = vi.spyOn(pool, 'query').mockImplementation(((
    ...args: unknown[]
  ) => {
    if (
      typeof args[0] === 'string' &&
      args[0].includes('FROM "webhook_endpoint"')
    ) {
      return Promise.reject(new Error('synthetic webhook database failure'));
    }
    return (original as (...values: unknown[]) => unknown)(...args);
  }) as typeof pool.query);
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const posted = await app.request('/api/ledger/transactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({
        date: todayOn(),
        kind: 'expense',
        accountId: book.accountId,
        amountMinor: 1500,
        currency: 'LKR',
        payee: 'Market',
      }),
    });
    expect(posted.status).toBe(200);
    expect(JSON.stringify(info.mock.calls)).toContain('webhook.failed');
    expect(JSON.stringify(info.mock.calls)).not.toContain(
      'synthetic webhook database failure',
    );
  } finally {
    query.mockRestore();
    info.mockRestore();
  }
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const body = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(body.accounts[0]?.balanceMinor).toBe(-1500);
});
