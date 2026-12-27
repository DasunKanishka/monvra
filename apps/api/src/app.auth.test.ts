import { createHmac, randomUUID } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://monvra:monvra@127.0.0.1:5432/monvra';
const secret = 'test-only-better-auth-secret-value';
const origin = 'http://127.0.0.1:5173';
const password = 'correct-horse-battery';
// Authentication rate limits are shared by client address, so isolate this file
// from other test files that reset those limits.
const admin = new Client({ connectionString: databaseUrl });
const databaseName = `monvra_auth_${randomUUID().replaceAll('-', '')}`;
let pool: Pool;
let created = false;

beforeAll(async () => {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  created = true;
  const url = new URL(databaseUrl);
  url.pathname = `/${databaseName}`;
  pool = new Pool({ connectionString: url.toString() });
  await migratePostgres(pool);
  await pool.query('DELETE FROM "rateLimit"');
});

afterAll(async () => {
  await pool?.end();
  if (created) {
    await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  }
  await admin.end();
});

function createTestApp(secureCookies = false) {
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    secureCookies,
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

function sessionCookie(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find(
      (cookie) =>
        cookie.startsWith('better-auth.session_token=') ||
        cookie.startsWith('__Secure-better-auth.session_token='),
    );
}

function hasUsableSessionCookie(response: Response): boolean {
  const cookie = sessionCookie(response);
  if (!cookie) {
    return false;
  }
  const value = cookie.split(';', 1)[0]?.split('=', 2)[1];
  return Boolean(value) && !/Max-Age=0/i.test(cookie);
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

test('registers a user and stores a hashed credential', async () => {
  const app = createTestApp();
  const email = `owner-${Date.now()}@example.com`;
  const response = await signUp(app, email);

  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user?: { email?: string; locale?: string; primaryCurrency?: string };
  };
  expect(payload.user?.email).toBe(email);
  expect(payload.user?.locale).toBe('en');
  expect(payload.user?.primaryCurrency).toBe('LKR');

  const stored = await pool.query<{ password: string | null }>(
    'SELECT password FROM "account" WHERE "accountId" = (SELECT id FROM "user" WHERE email = $1)',
    [email],
  );
  expect(stored.rows[0]?.password).toBeTruthy();
  expect(stored.rows[0]?.password).not.toBe(password);
});

test('password sign-in for a TOTP-enrolled user starts a challenge, not a workspace session', async () => {
  const app = createTestApp();
  const email = `totp-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  expect(registered.status).toBe(200);
  const registeredCookies = cookieHeader(registered);

  const enabled = await app.request('/api/auth/two-factor/enable', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: registeredCookies,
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
      cookie: cookieHeader(enabled) || registeredCookies,
    },
    body: JSON.stringify({ code: totpCode(secretMatch![1]!) }),
  });
  expect(verified.status).toBe(200);

  await app.request('/api/auth/sign-out', {
    method: 'POST',
    headers: {
      origin,
      cookie: cookieHeader(verified) || registeredCookies,
    },
  });

  const signedIn = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ email, password }),
  });
  expect(signedIn.status).toBe(200);
  const payload = (await signedIn.json()) as {
    twoFactorRedirect?: boolean;
    token?: string;
  };
  expect(payload.twoFactorRedirect).toBe(true);
  expect(hasUsableSessionCookie(signedIn)).toBe(false);

  const session = await app.request('/api/auth/get-session', {
    headers: {
      origin,
      cookie: cookieHeader(signedIn),
    },
  });
  expect(await session.json()).toBeNull();
});

test('logout clears the session cookie', async () => {
  const app = createTestApp();
  const email = `logout-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  expect(registered.status).toBe(200);

  const loggedOut = await app.request('/api/auth/sign-out', {
    method: 'POST',
    headers: {
      origin,
      cookie: cookieHeader(registered),
    },
  });
  expect(loggedOut.status).toBe(200);
  const cleared = sessionCookie(loggedOut);
  expect(cleared).toBeTruthy();
  expect(cleared).toMatch(/Max-Age=0|Expires=/i);

  const session = await app.request('/api/auth/get-session', {
    headers: {
      origin,
      cookie: cookieHeader(loggedOut),
    },
  });
  expect(await session.json()).toBeNull();
});

test('session cookies are HTTP-only and Secure when production cookies are required', async () => {
  const localApp = createTestApp(false);
  const localSignup = await signUp(
    localApp,
    `cookie-local-${Date.now()}@example.com`,
  );
  expect(localSignup.status).toBe(200);
  const localCookie = sessionCookie(localSignup);
  expect(localCookie).toMatch(/HttpOnly/i);
  expect(localCookie).not.toMatch(/;\s*Secure/i);

  const productionApp = createTestApp(true);
  const productionSignup = await signUp(
    productionApp,
    `cookie-secure-${Date.now()}@example.com`,
  );
  expect(productionSignup.status).toBe(200);
  const productionCookie = sessionCookie(productionSignup);
  expect(productionCookie).toMatch(/HttpOnly/i);
  expect(productionCookie).toMatch(/Secure/i);
});

async function enrollTotp(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<{ cookies: string; secret: string }> {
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
  return {
    cookies: cookieHeader(verified) || cookies,
    secret: secretMatch![1]!,
  };
}

test('new users cannot open the workspace before TOTP enrollment', async () => {
  const app = createTestApp();
  const registered = await signUp(
    app,
    `workspace-new-${Date.now()}@example.com`,
  );
  expect(registered.status).toBe(200);

  const anonymous = await app.request('/api/workspace');
  expect(anonymous.status).toBe(401);

  const workspace = await app.request('/api/workspace', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(workspace.status).toBe(403);
});

test('password-only sign-in cannot open the workspace after TOTP enrollment', async () => {
  const app = createTestApp();
  const email = `workspace-totp-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const opened = await app.request('/api/workspace', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(opened.status).toBe(200);

  await app.request('/api/auth/sign-out', {
    method: 'POST',
    headers: { origin, cookie: enrolled.cookies },
  });

  const challenged = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ email, password }),
  });
  expect(challenged.status).toBe(200);
  expect(
    ((await challenged.json()) as { twoFactorRedirect?: boolean })
      .twoFactorRedirect,
  ).toBe(true);

  const blocked = await app.request('/api/workspace', {
    headers: { origin, cookie: cookieHeader(challenged) },
  });
  expect(blocked.status).toBe(401);
});

test('repeated failed second-factor attempts lock the account', async () => {
  const app = createTestApp();
  const email = `lockout-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));
  await app.request('/api/auth/sign-out', {
    method: 'POST',
    headers: { origin, cookie: enrolled.cookies },
  });

  let failures = 0;
  while (failures < 10) {
    const challenged = await app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
      },
      body: JSON.stringify({ email, password }),
    });
    expect(challenged.status).toBe(200);
    const challengeCookies = cookieHeader(challenged);

    for (let attempt = 0; attempt < 5 && failures < 10; attempt += 1) {
      const failed = await app.request('/api/auth/two-factor/verify-totp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: challengeCookies,
        },
        body: JSON.stringify({ code: '000000' }),
      });
      expect(failed.status).toBe(401);
      failures += 1;
    }
  }

  const lockedChallenge = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ email, password }),
  });
  expect(lockedChallenge.status).toBe(200);

  const locked = await app.request('/api/auth/two-factor/verify-totp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(lockedChallenge),
    },
    body: JSON.stringify({ code: '000000' }),
  });
  expect(locked.status).toBe(429);
  expect(((await locked.json()) as { code?: string }).code).toBe(
    'ACCOUNT_TEMPORARILY_LOCKED',
  );
});

test('an unused backup code completes the second factor and cannot be reused', async () => {
  const app = createTestApp();
  const email = `backup-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enabled = await app.request('/api/auth/two-factor/enable', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(registered),
    },
    body: JSON.stringify({ password, method: 'totp' }),
  });
  expect(enabled.status).toBe(200);
  const enrollment = (await enabled.json()) as {
    totpURI?: string;
    backupCodes?: string[];
  };
  const secretMatch = enrollment.totpURI?.match(/secret=([^&]+)/i);
  const backupCode = enrollment.backupCodes?.[0];
  expect(secretMatch?.[1]).toBeTruthy();
  expect(backupCode).toBeTruthy();

  const verified = await app.request('/api/auth/two-factor/verify-totp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(enabled) || cookieHeader(registered),
    },
    body: JSON.stringify({ code: totpCode(secretMatch![1]!) }),
  });
  expect(verified.status).toBe(200);

  await app.request('/api/auth/sign-out', {
    method: 'POST',
    headers: { origin, cookie: cookieHeader(verified) },
  });

  const challenged = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ email, password }),
  });
  expect(challenged.status).toBe(200);

  const recovered = await app.request(
    '/api/auth/two-factor/verify-backup-code',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookieHeader(challenged),
      },
      body: JSON.stringify({ code: backupCode }),
    },
  );
  expect(recovered.status).toBe(200);

  const workspace = await app.request('/api/workspace', {
    headers: { origin, cookie: cookieHeader(recovered) },
  });
  expect(workspace.status).toBe(200);

  await app.request('/api/auth/sign-out', {
    method: 'POST',
    headers: { origin, cookie: cookieHeader(recovered) },
  });

  const challengedAgain = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ email, password }),
  });
  const reused = await app.request('/api/auth/two-factor/verify-backup-code', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(challengedAgain),
    },
    body: JSON.stringify({ code: backupCode }),
  });
  expect(reused.status).not.toBe(200);

  const blocked = await app.request('/api/workspace', {
    headers: { origin, cookie: cookieHeader(reused) },
  });
  expect(blocked.status).toBe(401);
});

test('authenticated password change remains available after TOTP enrollment', async () => {
  const app = createTestApp();
  const email = `password-change-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const anonymous = await app.request('/api/auth/change-password', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      currentPassword: password,
      newPassword: 'new-correct-horse-battery',
    }),
  });
  expect(anonymous.status).toBe(401);

  const changed = await app.request('/api/auth/change-password', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({
      currentPassword: password,
      newPassword: 'new-correct-horse-battery',
    }),
  });
  expect(changed.status).toBe(200);
});

test('session list hides tokens and revoking another session invalidates it', async () => {
  const app = createTestApp();
  const email = `sessions-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const first = await enrollTotp(app, cookieHeader(registered));

  const anonymous = await app.request('/api/sessions');
  expect(anonymous.status).toBe(401);

  const challenged = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ email, password }),
  });
  const secondVerified = await app.request('/api/auth/two-factor/verify-totp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookieHeader(challenged),
    },
    body: JSON.stringify({ code: totpCode(first.secret) }),
  });
  expect(secondVerified.status).toBe(200);
  const secondCookies = cookieHeader(secondVerified);

  const listed = await app.request('/api/sessions', {
    headers: { origin, cookie: secondCookies },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as {
    sessions?: Array<{ id?: string; token?: string; current?: boolean }>;
  };
  expect(payload.sessions?.length).toBeGreaterThanOrEqual(2);
  expect(
    payload.sessions?.every((session) => session.token === undefined),
  ).toBe(true);
  const other = payload.sessions?.find((session) => session.current === false);
  expect(other?.id).toBeTruthy();

  const revoked = await app.request(`/api/sessions/${other!.id}/revoke`, {
    method: 'POST',
    headers: { origin, cookie: secondCookies },
  });
  expect(revoked.status).toBe(200);

  const stale = await app.request('/api/workspace', {
    headers: { origin, cookie: first.cookies },
  });
  expect(stale.status).toBe(401);

  const current = await app.request('/api/workspace', {
    headers: { origin, cookie: secondCookies },
  });
  expect(current.status).toBe(200);
});

test('passkey registration options require an enrolled session', async () => {
  const app = createTestApp();
  const anonymous = await app.request(
    '/api/auth/passkey/generate-register-options',
    { headers: { origin } },
  );
  expect(anonymous.status).toBe(401);

  const registered = await signUp(app, `passkey-new-${Date.now()}@example.com`);
  const unenrolled = await app.request(
    '/api/auth/passkey/generate-register-options',
    { headers: { origin, cookie: cookieHeader(registered) } },
  );
  expect(unenrolled.status).toBe(403);

  const enrolled = await enrollTotp(app, cookieHeader(registered));
  const allowed = await app.request(
    '/api/auth/passkey/generate-register-options',
    { headers: { origin, cookie: enrolled.cookies } },
  );
  expect(allowed.status).toBe(200);
  const options = (await allowed.json()) as {
    challenge?: string;
    rp?: { id?: string };
  };
  expect(options.challenge).toBeTruthy();
  expect(options.rp?.id).toBe('localhost');
});

test('a session without a completed second factor cannot open the workspace', async () => {
  const app = createTestApp();
  const email = `passkey-gate-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const opened = await app.request('/api/workspace', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(opened.status).toBe(200);

  const session = await app.request('/api/auth/get-session', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(
    (
      (await session.json()) as {
        session?: { twoFactorVerified?: boolean };
      }
    ).session?.twoFactorVerified,
  ).toBe(true);

  await pool.query(
    'UPDATE "session" SET "twoFactorVerified" = false WHERE "userId" = (SELECT id FROM "user" WHERE email = $1)',
    [email],
  );

  const blocked = await app.request('/api/workspace', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(blocked.status).toBe(403);

  const sessionsBlocked = await app.request('/api/sessions', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(sessionsBlocked.status).toBe(403);

  const verified = await app.request('/api/auth/two-factor/verify-totp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({ code: totpCode(enrolled.secret) }),
  });
  expect(verified.status).toBe(200);

  const restored = await app.request('/api/workspace', {
    headers: {
      origin,
      cookie: cookieHeader(verified) || enrolled.cookies,
    },
  });
  expect(restored.status).toBe(200);
});

test('new users receive default profile preferences', async () => {
  const app = createTestApp();
  const email = `prefs-default-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const response = await app.request('/api/preferences', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    name: 'Owner',
    locale: 'en',
    timeZone: 'Asia/Colombo',
    primaryCurrency: 'LKR',
  });
});

test('unauthenticated preference requests are rejected', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/preferences', {
    headers: { origin },
  });
  expect(listed.status).toBe(401);

  const updated = await app.request('/api/preferences', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'USD',
    }),
  });
  expect(updated.status).toBe(401);
});

test('the signed-in user can update profile preferences', async () => {
  const app = createTestApp();
  const email = `prefs-update-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const updated = await app.request('/api/preferences', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({
      name: 'Ledger Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'USD',
    }),
  });
  expect(updated.status).toBe(200);
  expect(await updated.json()).toEqual({
    name: 'Ledger Owner',
    locale: 'en',
    timeZone: 'Asia/Colombo',
    primaryCurrency: 'USD',
  });

  const listed = await app.request('/api/preferences', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as Record<string, unknown>;
  expect(payload).toEqual({
    name: 'Ledger Owner',
    locale: 'en',
    timeZone: 'Asia/Colombo',
    primaryCurrency: 'USD',
  });
  expect(payload).not.toHaveProperty('amount');
  expect(payload).not.toHaveProperty('convertedAmount');
});

test('invalid preference updates are rejected', async () => {
  const app = createTestApp();
  const email = `prefs-invalid-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const updated = await app.request('/api/preferences', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Not/AZone',
      primaryCurrency: 'US',
    }),
  });
  expect(updated.status).toBe(400);

  const unknownCurrency = await app.request('/api/preferences', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'ZZZ',
    }),
  });
  expect(unknownCurrency.status).toBe(400);
});

test('identity export returns profile data without secrets', async () => {
  const app = createTestApp();
  const email = `export-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const anonymous = await app.request('/api/account/export', {
    headers: { origin },
  });
  expect(anonymous.status).toBe(401);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    user?: {
      email?: string;
      name?: string;
      locale?: string;
      timeZone?: string;
      primaryCurrency?: string;
    };
    sessions?: Array<Record<string, unknown>>;
  };
  expect(payload.user).toMatchObject({
    email,
    name: 'Owner',
    locale: 'en',
    timeZone: 'Asia/Colombo',
    primaryCurrency: 'LKR',
  });
  const serialized = JSON.stringify(payload);
  expect(serialized).not.toMatch(/password|secret|backupCodes|token/i);
  expect(payload.sessions?.[0]).not.toHaveProperty('token');
});

test('account deletion requires the password and removes identity records', async () => {
  const app = createTestApp();
  const email = `delete-${Date.now()}@example.com`;
  const registered = await signUp(app, email);
  const enrolled = await enrollTotp(app, cookieHeader(registered));

  const missingPassword = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({}),
  });
  expect(missingPassword.status).toBe(400);

  const wrongPassword = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({ password: 'wrong-password-12' }),
  });
  expect(wrongPassword.status).toBe(400);

  const deleted = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: enrolled.cookies,
    },
    body: JSON.stringify({ password }),
  });
  expect(deleted.status).toBe(200);

  const remaining = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM "user" WHERE email = $1',
    [email],
  );
  expect(remaining.rows[0]?.count).toBe('0');

  const session = await app.request('/api/auth/get-session', {
    headers: { origin, cookie: enrolled.cookies },
  });
  expect(await session.json()).toBeNull();
});

test('operator recovery is not a public HTTP reset', async () => {
  const app = createTestApp();
  const reset = await app.request('/api/operator/recover', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com' }),
  });
  expect(reset.status).toBe(404);

  const passwordReset = await app.request('/api/auth/request-password-reset', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com' }),
  });
  expect(passwordReset.status).toBeGreaterThanOrEqual(400);
});

function createRateLimitedApp(
  turnstileSecret?: string,
  turnstileSiteKey?: string,
) {
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    rateLimit: true,
    turnstileSecret,
  });
  return createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
    auth,
    database: pool,
    turnstileSiteKey,
  });
}

test('registration, login, and TOTP endpoints are rate-limited', async () => {
  await pool.query('DELETE FROM "rateLimit"');
  const setupApp = createTestApp();
  const email = `limit-${Date.now()}@example.com`;
  const registered = await signUp(setupApp, email);
  const enrolled = await enrollTotp(setupApp, cookieHeader(registered));
  await pool.query('DELETE FROM "rateLimit"');

  const app = createRateLimitedApp();
  const signUpStatuses: number[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        'x-forwarded-for': '203.0.113.10',
      },
      body: JSON.stringify({
        name: 'Owner',
        email: `limit-signup-${Date.now()}-${attempt}@example.com`,
        password,
      }),
    });
    signUpStatuses.push(response.status);
  }
  expect(signUpStatuses).toContain(429);

  await pool.query('DELETE FROM "rateLimit"');
  const signInStatuses: number[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        'x-forwarded-for': '203.0.113.11',
      },
      body: JSON.stringify({ email, password: 'wrong-password-12' }),
    });
    signInStatuses.push(response.status);
  }
  expect(signInStatuses).toContain(429);

  await pool.query('DELETE FROM "rateLimit"');
  const challenge = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      'x-forwarded-for': '203.0.113.12',
    },
    body: JSON.stringify({ email, password }),
  });
  expect(challenge.status).toBe(200);
  const challengeCookies = cookieHeader(challenge) || enrolled.cookies;
  const totpStatuses: number[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await app.request('/api/auth/two-factor/verify-totp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: challengeCookies,
        'x-forwarded-for': '203.0.113.12',
      },
      body: JSON.stringify({ code: '000000' }),
    });
    totpStatuses.push(response.status);
  }
  expect(totpStatuses).toContain(429);
});

test('Turnstile is skipped when keys are absent and required when configured', async () => {
  await pool.query('DELETE FROM "rateLimit"');
  const openApp = createRateLimitedApp();
  const allowed = await signUp(
    openApp,
    `turnstile-open-${Date.now()}@example.com`,
  );
  expect(allowed.status).toBe(200);

  const openOptions = await openApp.request('/api/bot-protection', {
    headers: { origin },
  });
  expect(openOptions.status).toBe(200);
  expect(await openOptions.json()).toEqual({ turnstileSiteKey: null });

  const guarded = createRateLimitedApp(
    '1x0000000000000000000000000000000AA',
    '1x00000000000000000000AA',
  );
  const blockedSignUp = await guarded.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      name: 'Owner',
      email: `turnstile-blocked-${Date.now()}@example.com`,
      password,
    }),
  });
  expect(blockedSignUp.status).toBe(400);

  const blockedSignIn = await guarded.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      email: 'owner@example.com',
      password,
    }),
  });
  expect(blockedSignIn.status).toBe(400);

  const guardedOptions = await guarded.request('/api/bot-protection', {
    headers: { origin },
  });
  expect(await guardedOptions.json()).toEqual({
    turnstileSiteKey: '1x00000000000000000000AA',
  });

  const accepted = await guarded.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      'x-captcha-response': 'XXXX.DUMMY.TOKEN.XXXX',
    },
    body: JSON.stringify({
      name: 'Owner',
      email: `turnstile-ok-${Date.now()}@example.com`,
      password,
    }),
  });
  expect(accepted.status).toBe(200);
});

test('production authentication and passkeys use only the configured HTTPS origin', async () => {
  const publicOrigin = 'https://money.example.com';
  const email = `production-origin-${Date.now()}@example.com`;
  const auth = createAuth({
    database: pool,
    secret,
    baseURL: publicOrigin,
    secureCookies: true,
    rateLimit: false,
    production: true,
    ownerEmail: email,
  });
  const request = (
    path: string,
    requestOrigin: string,
    body?: unknown,
    cookie = '',
  ) =>
    auth.handler(
      new Request(`${publicOrigin}/api/auth${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          origin: requestOrigin,
          cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const development = createAuth({
    database: pool,
    secret,
    baseURL: 'http://127.0.0.1:8787',
    rateLimit: false,
  });
  const created = await development.handler(
    new Request('http://127.0.0.1:8787/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ name: 'Owner', email, password }),
    }),
  );
  expect(created.status).toBe(200);
  const registered = await request('/sign-in/email', publicOrigin, {
    email,
    password,
  });
  expect(registered.status).toBe(200);
  expect(sessionCookie(registered)).toContain('Secure');

  for (const rejected of [
    'http://localhost:5173',
    'http://127.0.0.1:8787',
    'https://other.example.com',
  ]) {
    const response = await request(
      '/sign-in/email',
      rejected,
      { email, password },
      cookieHeader(registered),
    );
    expect(response.status).toBe(403);
  }

  const enabled = await request(
    '/two-factor/enable',
    publicOrigin,
    { password, method: 'totp' },
    cookieHeader(registered),
  );
  expect(enabled.status).toBe(200);
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const verified = await request(
    '/two-factor/verify-totp',
    publicOrigin,
    { code: totpCode(new URL(totpURI).searchParams.get('secret')!) },
    cookieHeader(enabled) || cookieHeader(registered),
  );
  expect(verified.status).toBe(200);
  const passkey = await request(
    '/passkey/generate-register-options',
    publicOrigin,
    undefined,
    cookieHeader(verified),
  );
  expect(passkey.status).toBe(200);
  expect(((await passkey.json()) as { rp: { id: string } }).rp.id).toBe(
    'money.example.com',
  );
});
