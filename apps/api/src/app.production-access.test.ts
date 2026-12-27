import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

const adminUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const admin = new pg.Client({ connectionString: adminUrl });
const databaseName = `monvra_access_${randomUUID().replaceAll('-', '')}`;
let pool: pg.Pool;
const origin = 'https://money.example.com';
const owner = 'owner@example.com';
const password = 'correct-horse-battery';
const secret = randomBytes(32).toString('hex');

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  pool = new pg.Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
});

beforeEach(async () => {
  await pool.query('TRUNCATE TABLE "user" CASCADE');
});

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.end();
});

function setup(ownerEmail: string | undefined = owner) {
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: origin,
    secureCookies: true,
    rateLimit: false,
    production: true,
    ownerEmail,
  });
  const app = createApp({
    env: { MONVRA_ENV: 'production' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
  });
  const request = (path: string, body?: unknown, cookie = '') =>
    app.request(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin,
        cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { auth, request };
}

function cookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';', 1)[0]!)
    .filter((cookie) => cookie.split('=')[1])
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

async function enroll(
  request: ReturnType<typeof setup>['request'],
  registered: Response,
) {
  const enabled = await request(
    '/api/auth/two-factor/enable',
    { password, method: 'totp' },
    cookies(registered),
  );
  expect(enabled.status).toBe(200);
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const totpSecret = new URL(totpURI).searchParams.get('secret')!;
  const verified = await request(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(totpSecret) },
    cookies(enabled) || cookies(registered),
  );
  expect(verified.status).toBe(200);
  return { cookie: cookies(verified), totpSecret };
}

test('production refuses registration by anyone except the configured owner', async () => {
  const { request } = setup();
  const refused = await request('/api/auth/sign-up/email', {
    name: 'Other',
    email: 'other@example.com',
    password,
  });
  expect(refused.status).toBe(403);
  expect((await pool.query('SELECT id FROM "user"')).rowCount).toBe(0);

  const unconfigured = setup('');
  const closed = await unconfigured.request('/api/auth/sign-up/email', {
    name: 'Owner',
    email: owner,
    password,
  });
  expect(closed.status).toBe(403);

  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified")
     VALUES ('existing', 'Existing', 'existing@example.com', false)`,
  );
  const second = await request('/api/auth/sign-up/email', {
    name: 'Owner',
    email: owner,
    password,
  });
  expect(second.status).toBe(403);
  expect((await pool.query('SELECT email FROM "user"')).rows).toEqual([
    { email: 'existing@example.com' },
  ]);
});

test('concurrent owner registrations create one user and the existing owner can sign in', async () => {
  const { request } = setup();
  const responses = await Promise.all(
    [owner, owner.toUpperCase(), owner].map((email) =>
      request('/api/auth/sign-up/email', { name: 'Owner', email, password }),
    ),
  );
  expect(responses.filter((response) => response.status === 200)).toHaveLength(
    1,
  );
  expect((await pool.query('SELECT email FROM "user"')).rows).toEqual([
    { email: owner },
  ]);
  const registered = responses.find((response) => response.status === 200)!;
  const { totpSecret } = await enroll(request, registered);

  await pool.query('DELETE FROM "session"');
  const restored = setup();
  const signedIn = await restored.request('/api/auth/sign-in/email', {
    email: owner,
    password,
  });
  expect(signedIn.status).toBe(200);
  const verified = await restored.request(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(totpSecret) },
    cookies(signedIn),
  );
  expect(verified.status).toBe(200);
  expect(
    (await restored.request('/api/workspace', undefined, cookies(verified)))
      .status,
  ).toBe(200);
});

test('production blocks invitations and membership transfers while personal workspaces work', async () => {
  const { request } = setup();
  const registered = await request('/api/auth/sign-up/email', {
    name: 'Owner',
    email: owner,
    password,
  });
  expect(registered.status).toBe(200);
  const { cookie } = await enroll(request, registered);
  const userId = (await pool.query<{ id: string }>('SELECT id FROM "user"'))
    .rows[0]!.id;

  const workspaces = await request('/api/workspaces', undefined, cookie);
  expect(workspaces.status).toBe(200);
  expect(await workspaces.json()).toMatchObject({
    workspaces: [{ kind: 'personal' }],
  });

  const household = await request(
    '/api/households',
    { name: 'Private household' },
    cookie,
  );
  expect(household.status).toBe(200);
  const { id } = (await household.json()) as { id: string };

  const invitation = await request(
    `/api/households/${id}/invitations`,
    { email: 'other@example.com', role: 'editor' },
    cookie,
  );
  expect(invitation.status).toBe(403);

  await pool.query(
    `INSERT INTO "workspace_invitation"
       (id, "workspaceId", "inviteeEmail", role, "tokenHash", "expiresAt", "invitedByUserId")
     VALUES ('old', $1, $2, 'editor', $3, CURRENT_TIMESTAMP + interval '1 day', $4)`,
    [id, owner, createHash('sha256').update('old-token').digest('hex'), userId],
  );
  const accepted = await request(
    '/api/households/invitations/accept',
    { token: 'old-token' },
    cookie,
  );
  expect(accepted.status).toBe(403);
  expect(
    (
      await pool.query(
        'SELECT "acceptedAt" FROM "workspace_invitation" WHERE id = $1',
        ['old'],
      )
    ).rows,
  ).toEqual([{ acceptedAt: null }]);

  const transfer = await request(
    `/api/households/${id}/transfer`,
    { userId: 'other', revision: 1 },
    cookie,
  );
  expect(transfer.status).toBe(403);

  const policy = await request('/api/access-policy');
  expect(await policy.json()).toEqual({
    privatePilot: true,
    registrationAvailable: false,
  });
});
