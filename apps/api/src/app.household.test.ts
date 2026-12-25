import { createHmac } from 'node:crypto';
import { migratePostgres } from '@monvra/infra-db';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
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

async function cashBalance(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<number> {
  const accounts = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: cookies },
  });
  const body = (await accounts.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  return body.accounts[0]?.balanceMinor ?? 0;
}

async function openCashBook(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
): Promise<{ accountId: string; categoryId: string }> {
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
  const accountBody = (await account.json()) as { id: string };
  const opening = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: accountBody.id,
      amountMinor: 20000,
      currency: 'LKR',
    }),
  });
  expect(opening.status).toBe(200);
  const category = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  expect(category.status).toBe(200);
  return {
    accountId: accountBody.id,
    categoryId: ((await category.json()) as { id: string }).id,
  };
}

test('unauthenticated household requests fail closed', async () => {
  const app = createTestApp();
  const listed = await app.request('/api/workspaces');
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ name: 'Home' }),
  });
  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('password-only sessions cannot read households', async () => {
  const app = createTestApp();
  const registered = await signUp(
    app,
    `household-totp-${Date.now()}@example.com`,
  );
  const listed = await app.request('/api/workspaces', {
    headers: { origin, cookie: cookieHeader(registered) },
  });
  expect(listed.status).toBe(403);
});

test('concurrent personal workspace reads succeed after enrollment', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `household-race-${Date.now()}@example.com`,
  );
  const responses = await Promise.all([
    ...Array.from({ length: 10 }, () =>
      app.request('/api/workspaces', {
        headers: { origin, cookie: cookies },
      }),
    ),
    ...Array.from({ length: 10 }, () =>
      app.request('/api/ledger/accounts', {
        headers: { origin, cookie: cookies },
      }),
    ),
  ]);
  expect(responses.map((response) => response.status)).toEqual(
    Array.from({ length: 20 }, () => 200),
  );
});

test('creating a household leaves the owner personal balances unchanged', async () => {
  const app = createTestApp();
  const cookies = await enrolledCookies(
    app,
    `household-create-${Date.now()}@example.com`,
  );
  await openCashBook(app, cookies);
  const before = await cashBalance(app, cookies);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: cookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
  expect(created.status).toBe(200);
  const household = (await created.json()) as {
    id: string;
    kind: string;
    name: string;
  };
  expect(household.kind).toBe('household');
  expect(household.name).toBe('Home');
  expect(await cashBalance(app, cookies)).toBe(before);

  const listed = await app.request('/api/workspaces', {
    headers: { origin, cookie: cookies },
  });
  expect(listed.status).toBe(200);
  const workspaces = (await listed.json()) as {
    workspaces: Array<{ id: string; kind: string }>;
  };
  expect(workspaces.workspaces.some((row) => row.kind === 'personal')).toBe(
    true,
  );
  expect(workspaces.workspaces.some((row) => row.id === household.id)).toBe(
    true,
  );
});

test('a matching enrolled invitee can accept and a mismatched email is refused', async () => {
  const app = createTestApp();
  const ownerEmail = `household-owner-${Date.now()}@example.com`;
  const memberEmail = `household-member-${Date.now()}@example.com`;
  const strangerEmail = `household-stranger-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const memberCookies = await enrolledCookies(app, memberEmail);
  const strangerCookies = await enrolledCookies(app, strangerEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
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
      body: JSON.stringify({ email: memberEmail, role: 'editor' }),
    },
  );
  expect(invited.status).toBe(200);
  const invitation = (await invited.json()) as {
    token: string;
    mailDelivered: boolean;
  };
  expect(invitation.token).toBeTruthy();
  expect(invitation.mailDelivered).toBe(false);

  const mismatched = await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: strangerCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  expect(mismatched.status).toBe(403);

  const accepted = await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: memberCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  expect(accepted.status).toBe(200);

  const reused = await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: memberCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  expect(reused.status).toBe(400);
});

test('an expired invitation is refused', async () => {
  const app = createTestApp();
  const ownerEmail = `household-expire-owner-${Date.now()}@example.com`;
  const memberEmail = `household-expire-member-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const memberCookies = await enrolledCookies(app, memberEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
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
      body: JSON.stringify({ email: memberEmail, role: 'viewer' }),
    },
  );
  const invitation = (await invited.json()) as { id: string; token: string };
  await pool.query(
    `UPDATE "workspace_invitation" SET "expiresAt" = $1 WHERE id = $2`,
    ['2020-01-01T00:00:00.000Z', invitation.id],
  );
  const accepted = await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: memberCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  expect(accepted.status).toBe(400);
});

test('only the owner can transfer ownership and a stale role change conflicts', async () => {
  const app = createTestApp();
  const ownerEmail = `household-role-owner-${Date.now()}@example.com`;
  const memberEmail = `household-role-member-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const memberCookies = await enrolledCookies(app, memberEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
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
      body: JSON.stringify({ email: memberEmail, role: 'administrator' }),
    },
  );
  const invitation = (await invited.json()) as { token: string };
  await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: memberCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  const details = await app.request(`/api/households/${household.id}`, {
    headers: { origin, cookie: ownerCookies },
  });
  const body = (await details.json()) as {
    members: Array<{ userId: string; role: string; revision: number }>;
  };
  const member = body.members.find((row) => row.role === 'administrator');
  expect(member).toBeTruthy();

  const adminTransfer = await app.request(
    `/api/households/${household.id}/transfer`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: memberCookies,
      },
      body: JSON.stringify({ userId: member!.userId, revision: 1 }),
    },
  );
  expect(adminTransfer.status).toBe(403);

  const stale = await app.request(
    `/api/households/${household.id}/members/${member!.userId}`,
    {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: ownerCookies,
      },
      body: JSON.stringify({ role: 'editor', revision: 99 }),
    },
  );
  expect(stale.status).toBe(409);
});

function workspaceHeaders(cookies: string, workspaceId: string) {
  return {
    'content-type': 'application/json',
    origin,
    cookie: cookies,
    'x-monvra-workspace': workspaceId,
  };
}

test('an editor can post a household LKR expense and a viewer cannot post', async () => {
  const app = createTestApp();
  const ownerEmail = `household-ledger-owner-${Date.now()}@example.com`;
  const editorEmail = `household-ledger-editor-${Date.now()}@example.com`;
  const viewerEmail = `household-ledger-viewer-${Date.now()}@example.com`;
  const strangerEmail = `household-ledger-stranger-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const editorCookies = await enrolledCookies(app, editorEmail);
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const strangerCookies = await enrolledCookies(app, strangerEmail);
  await openCashBook(app, ownerCookies);
  const personalBefore = await cashBalance(app, ownerCookies);

  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
  const household = (await created.json()) as { id: string };

  async function inviteAndAccept(
    email: string,
    cookies: string,
    role: 'editor' | 'viewer',
  ) {
    const invited = await app.request(
      `/api/households/${household.id}/invitations`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: ownerCookies,
        },
        body: JSON.stringify({ email, role }),
      },
    );
    const invitation = (await invited.json()) as { token: string };
    const accepted = await app.request('/api/households/invitations/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ token: invitation.token }),
    });
    expect(accepted.status).toBe(200);
  }

  await inviteAndAccept(editorEmail, editorCookies, 'editor');
  await inviteAndAccept(viewerEmail, viewerCookies, 'viewer');

  const householdAccount = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: workspaceHeaders(ownerCookies, household.id),
    body: JSON.stringify({
      name: 'Household cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  expect(householdAccount.status).toBe(200);
  const account = (await householdAccount.json()) as { id: string };
  const opening = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: workspaceHeaders(ownerCookies, household.id),
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: account.id,
      amountMinor: 20000,
      currency: 'LKR',
    }),
  });
  expect(opening.status).toBe(200);
  const householdCategory = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: workspaceHeaders(ownerCookies, household.id),
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  expect(householdCategory.status).toBe(200);
  const category = (await householdCategory.json()) as { id: string };

  const editorPost = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: workspaceHeaders(editorCookies, household.id),
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: account.id,
      categoryId: category.id,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    }),
  });
  expect(editorPost.status).toBe(200);

  const viewerRead = await app.request('/api/ledger/transactions', {
    headers: {
      origin,
      cookie: viewerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(viewerRead.status).toBe(200);
  const viewerBooks = (await viewerRead.json()) as {
    transactions: Array<{ payee: string; originalAmountMinor: number }>;
  };
  expect(
    viewerBooks.transactions.some(
      (row) => row.payee === 'Market' && row.originalAmountMinor === 1500,
    ),
  ).toBe(true);

  const viewerPost = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: workspaceHeaders(viewerCookies, household.id),
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: account.id,
      categoryId: category.id,
      amountMinor: 500,
      currency: 'LKR',
      payee: 'Viewer write',
    }),
  });
  expect(viewerPost.status).toBe(403);

  const strangerRead = await app.request('/api/ledger/transactions', {
    headers: {
      origin,
      cookie: strangerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(strangerRead.status).toBe(403);

  const memberPersonal = await app.request('/api/ledger/accounts', {
    headers: { origin, cookie: editorCookies },
  });
  expect(memberPersonal.status).toBe(200);
  const personalAccounts = (await memberPersonal.json()) as {
    accounts: Array<{ name: string }>;
  };
  expect(
    personalAccounts.accounts.some((row) => row.name === 'Household cash'),
  ).toBe(false);

  const listed = await app.request('/api/workspaces', {
    headers: { origin, cookie: ownerCookies },
  });
  const ownerWorkspaces = (await listed.json()) as {
    workspaces: Array<{ id: string; kind: string }>;
  };
  const ownerPersonal = ownerWorkspaces.workspaces.find(
    (row) => row.kind === 'personal',
  );
  expect(ownerPersonal).toBeTruthy();
  const stolenPersonal = await app.request('/api/ledger/accounts', {
    headers: {
      origin,
      cookie: editorCookies,
      'x-monvra-workspace': ownerPersonal!.id,
    },
  });
  expect(stolenPersonal.status).toBe(403);

  expect(await cashBalance(app, ownerCookies)).toBe(personalBefore);
});

test('account deletion is refused while the user owns a household with other members', async () => {
  const app = createTestApp();
  const ownerEmail = `household-delete-owner-${Date.now()}@example.com`;
  const memberEmail = `household-delete-member-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const memberCookies = await enrolledCookies(app, memberEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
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
      body: JSON.stringify({ email: memberEmail, role: 'viewer' }),
    },
  );
  const invitation = (await invited.json()) as { token: string };
  await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: memberCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  const deleted = await app.request('/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ password }),
  });
  expect(deleted.status).toBe(409);
});

test('household goals and bills stay in the selected workspace', async () => {
  const app = createTestApp();
  const ownerEmail = `household-planning-owner-${Date.now()}@example.com`;
  const editorEmail = `household-planning-editor-${Date.now()}@example.com`;
  const viewerEmail = `household-planning-viewer-${Date.now()}@example.com`;
  const strangerEmail = `household-planning-stranger-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const editorCookies = await enrolledCookies(app, editorEmail);
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const strangerCookies = await enrolledCookies(app, strangerEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
  const household = (await created.json()) as { id: string };

  async function inviteAndAccept(
    email: string,
    cookies: string,
    role: 'editor' | 'viewer',
  ) {
    const invited = await app.request(
      `/api/households/${household.id}/invitations`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: ownerCookies,
        },
        body: JSON.stringify({ email, role }),
      },
    );
    const invitation = (await invited.json()) as { token: string };
    const accepted = await app.request('/api/households/invitations/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ token: invitation.token }),
    });
    expect(accepted.status).toBe(200);
  }

  await inviteAndAccept(editorEmail, editorCookies, 'editor');
  await inviteAndAccept(viewerEmail, viewerCookies, 'viewer');

  const personalBill = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({
      name: 'Personal rent',
      expectedAmountMinor: 50000,
      currency: 'LKR',
      cadence: 'monthly',
      nextDueOn: todayOn(),
    }),
  });
  expect(personalBill.status).toBe(200);

  const householdBill = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: workspaceHeaders(ownerCookies, household.id),
    body: JSON.stringify({
      name: 'Household rent',
      expectedAmountMinor: 75000,
      currency: 'LKR',
      cadence: 'monthly',
      nextDueOn: todayOn(),
    }),
  });
  expect(householdBill.status).toBe(200);

  const householdGoal = await app.request('/api/planning/goals', {
    method: 'POST',
    headers: workspaceHeaders(editorCookies, household.id),
    body: JSON.stringify({
      name: 'Shared emergency',
      targetAmountMinor: 100000,
      plannedContributionMinor: 10000,
    }),
  });
  expect(householdGoal.status).toBe(200);

  const listedHouseholdBills = await app.request('/api/planning/bills', {
    headers: {
      origin,
      cookie: viewerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(listedHouseholdBills.status).toBe(200);
  const householdBills = (await listedHouseholdBills.json()) as {
    bills: Array<{ name: string }>;
  };
  expect(
    householdBills.bills.some((row) => row.name === 'Household rent'),
  ).toBe(true);
  expect(householdBills.bills.some((row) => row.name === 'Personal rent')).toBe(
    false,
  );

  const listedHouseholdGoals = await app.request('/api/planning/goals', {
    headers: {
      origin,
      cookie: viewerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(listedHouseholdGoals.status).toBe(200);
  const householdGoals = (await listedHouseholdGoals.json()) as {
    goals: Array<{ name: string }>;
  };
  expect(
    householdGoals.goals.some((row) => row.name === 'Shared emergency'),
  ).toBe(true);

  const personalBills = await app.request('/api/planning/bills', {
    headers: { origin, cookie: ownerCookies },
  });
  const ownerPersonalBills = (await personalBills.json()) as {
    bills: Array<{ name: string }>;
  };
  expect(
    ownerPersonalBills.bills.some((row) => row.name === 'Household rent'),
  ).toBe(false);
  expect(
    ownerPersonalBills.bills.some((row) => row.name === 'Personal rent'),
  ).toBe(true);

  const viewerGoal = await app.request('/api/planning/goals', {
    method: 'POST',
    headers: workspaceHeaders(viewerCookies, household.id),
    body: JSON.stringify({
      name: 'Viewer goal',
      targetAmountMinor: 1000,
      plannedContributionMinor: 100,
    }),
  });
  expect(viewerGoal.status).toBe(403);

  const strangerBills = await app.request('/api/planning/bills', {
    headers: {
      origin,
      cookie: strangerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(strangerBills.status).toBe(403);
});

async function openHouseholdBooks(
  app: ReturnType<typeof createTestApp>,
  cookies: string,
  workspaceId: string,
) {
  const account = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: workspaceHeaders(cookies, workspaceId),
    body: JSON.stringify({
      name: 'Household cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  expect(account.status).toBe(200);
  const accountBody = (await account.json()) as { id: string };
  const opening = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: workspaceHeaders(cookies, workspaceId),
    body: JSON.stringify({
      date: todayOn(),
      kind: 'opening_balance',
      accountId: accountBody.id,
      amountMinor: 20000,
      currency: 'LKR',
    }),
  });
  expect(opening.status).toBe(200);
  const category = await app.request('/api/ledger/categories', {
    method: 'POST',
    headers: workspaceHeaders(cookies, workspaceId),
    body: JSON.stringify({ name: 'Food', kind: 'expense' }),
  });
  expect(category.status).toBe(200);
  const categoryBody = (await category.json()) as { id: string };
  const posted = await app.request('/api/ledger/transactions', {
    method: 'POST',
    headers: workspaceHeaders(cookies, workspaceId),
    body: JSON.stringify({
      date: todayOn(),
      kind: 'expense',
      accountId: accountBody.id,
      categoryId: categoryBody.id,
      amountMinor: 1500,
      currency: 'LKR',
      payee: 'Market',
    }),
  });
  expect(posted.status).toBe(200);
  const postedBody = (await posted.json()) as {
    transactions?: Array<{ id: string; payee: string }>;
    id?: string;
  };
  const transactionId =
    postedBody.id ??
    postedBody.transactions?.find((row) => row.payee === 'Market')?.id;
  expect(transactionId).toBeTruthy();
  return {
    accountId: accountBody.id,
    categoryId: categoryBody.id,
    transactionId: transactionId!,
  };
}

test('an editor can comment and a viewer can read comments without writing', async () => {
  const app = createTestApp();
  const ownerEmail = `household-comment-owner-${Date.now()}@example.com`;
  const editorEmail = `household-comment-editor-${Date.now()}@example.com`;
  const viewerEmail = `household-comment-viewer-${Date.now()}@example.com`;
  const strangerEmail = `household-comment-stranger-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const editorCookies = await enrolledCookies(app, editorEmail);
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const strangerCookies = await enrolledCookies(app, strangerEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
  const household = (await created.json()) as { id: string };

  async function inviteAndAccept(
    email: string,
    cookies: string,
    role: 'editor' | 'viewer',
  ) {
    const invited = await app.request(
      `/api/households/${household.id}/invitations`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: ownerCookies,
        },
        body: JSON.stringify({ email, role }),
      },
    );
    const invitation = (await invited.json()) as { token: string };
    const accepted = await app.request('/api/households/invitations/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ token: invitation.token }),
    });
    expect(accepted.status).toBe(200);
  }

  await inviteAndAccept(editorEmail, editorCookies, 'editor');
  await inviteAndAccept(viewerEmail, viewerCookies, 'viewer');
  const books = await openHouseholdBooks(app, ownerCookies, household.id);
  const before = await app.request('/api/ledger/accounts', {
    headers: {
      origin,
      cookie: ownerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  const beforeBody = (await before.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };

  const commented = await app.request(
    `/api/ledger/transactions/${books.transactionId}/comments`,
    {
      method: 'POST',
      headers: workspaceHeaders(editorCookies, household.id),
      body: JSON.stringify({ body: 'Shared groceries' }),
    },
  );
  expect(commented.status).toBe(200);

  const viewerComments = await app.request(
    `/api/ledger/transactions/${books.transactionId}/comments`,
    {
      headers: {
        origin,
        cookie: viewerCookies,
        'x-monvra-workspace': household.id,
      },
    },
  );
  expect(viewerComments.status).toBe(200);
  const comments = (await viewerComments.json()) as {
    comments: Array<{ body: string }>;
  };
  expect(comments.comments.some((row) => row.body === 'Shared groceries')).toBe(
    true,
  );

  const viewerWrite = await app.request(
    `/api/ledger/transactions/${books.transactionId}/comments`,
    {
      method: 'POST',
      headers: workspaceHeaders(viewerCookies, household.id),
      body: JSON.stringify({ body: 'Viewer note' }),
    },
  );
  expect(viewerWrite.status).toBe(403);

  const strangerRead = await app.request(
    `/api/ledger/transactions/${books.transactionId}/comments`,
    {
      headers: {
        origin,
        cookie: strangerCookies,
        'x-monvra-workspace': household.id,
      },
    },
  );
  expect(strangerRead.status).toBe(403);

  const after = await app.request('/api/ledger/accounts', {
    headers: {
      origin,
      cookie: ownerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  const afterBody = (await after.json()) as {
    accounts: Array<{ balanceMinor: number }>;
  };
  expect(afterBody.accounts[0]?.balanceMinor).toBe(
    beforeBody.accounts[0]?.balanceMinor,
  );
});

test('account export includes readable household records without invite hashes', async () => {
  const app = createTestApp();
  const ownerEmail = `household-export-owner-${Date.now()}@example.com`;
  const memberEmail = `household-export-member-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const memberCookies = await enrolledCookies(app, memberEmail);
  const personalAccount = await app.request('/api/ledger/accounts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({
      name: 'Personal cash',
      kind: 'cash',
      currency: 'LKR',
    }),
  });
  expect(personalAccount.status).toBe(200);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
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
      body: JSON.stringify({ email: memberEmail, role: 'editor' }),
    },
  );
  const invitation = (await invited.json()) as { token: string };
  await app.request('/api/households/invitations/accept', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: memberCookies,
    },
    body: JSON.stringify({ token: invitation.token }),
  });
  await openHouseholdBooks(app, ownerCookies, household.id);

  const exported = await app.request('/api/account/export', {
    headers: { origin, cookie: memberCookies },
  });
  expect(exported.status).toBe(200);
  const payload = (await exported.json()) as {
    memberships?: Array<{ workspaceId: string; role: string }>;
    householdRecords?: Array<{
      workspaceId: string;
      financialAccounts?: Array<{ name: string }>;
      transactions?: Array<{ payee: string }>;
    }>;
    financialAccounts?: Array<{ name: string }>;
    invitations?: unknown;
    tokenHash?: unknown;
  };
  expect(
    payload.memberships?.some((row) => row.workspaceId === household.id),
  ).toBe(true);
  const householdExport = payload.householdRecords?.find(
    (row) => row.workspaceId === household.id,
  );
  expect(
    householdExport?.financialAccounts?.some(
      (row) => row.name === 'Household cash',
    ),
  ).toBe(true);
  expect(
    householdExport?.transactions?.some((row) => row.payee === 'Market'),
  ).toBe(true);
  expect(
    payload.financialAccounts?.some((row) => row.name === 'Personal cash'),
  ).toBe(false);
  expect(JSON.stringify(payload)).not.toContain(invitation.token);
  expect(JSON.stringify(payload)).not.toContain('tokenHash');
});

test('household budget, investment, business, intelligence, and report figures stay in the selected workspace', async () => {
  const app = createTestApp();
  const ownerEmail = `household-scope-owner-${Date.now()}@example.com`;
  const editorEmail = `household-scope-editor-${Date.now()}@example.com`;
  const viewerEmail = `household-scope-viewer-${Date.now()}@example.com`;
  const strangerEmail = `household-scope-stranger-${Date.now()}@example.com`;
  const ownerCookies = await enrolledCookies(app, ownerEmail);
  const editorCookies = await enrolledCookies(app, editorEmail);
  const viewerCookies = await enrolledCookies(app, viewerEmail);
  const strangerCookies = await enrolledCookies(app, strangerEmail);
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: ownerCookies,
    },
    body: JSON.stringify({ name: 'Home' }),
  });
  const household = (await created.json()) as { id: string };

  async function inviteAndAccept(
    email: string,
    cookies: string,
    role: 'editor' | 'viewer',
  ) {
    const invited = await app.request(
      `/api/households/${household.id}/invitations`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: ownerCookies,
        },
        body: JSON.stringify({ email, role }),
      },
    );
    const invitation = (await invited.json()) as { token: string };
    const accepted = await app.request('/api/households/invitations/accept', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: cookies,
      },
      body: JSON.stringify({ token: invitation.token }),
    });
    expect(accepted.status).toBe(200);
  }

  await inviteAndAccept(editorEmail, editorCookies, 'editor');
  await inviteAndAccept(viewerEmail, viewerCookies, 'viewer');
  const books = await openHouseholdBooks(app, ownerCookies, household.id);

  const period = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: workspaceHeaders(editorCookies, household.id),
    body: JSON.stringify({
      startOn: `${todayOn().slice(0, 8)}01`,
      endOn: todayOn(),
      currency: 'LKR',
    }),
  });
  expect(period.status).toBe(200);
  const viewerAllocate = await app.request('/api/budget/periods', {
    method: 'POST',
    headers: workspaceHeaders(viewerCookies, household.id),
    body: JSON.stringify({
      startOn: `${todayOn().slice(0, 8)}01`,
      endOn: todayOn(),
      currency: 'LKR',
    }),
  });
  expect(viewerAllocate.status).toBe(403);

  const portfolio = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: workspaceHeaders(editorCookies, household.id),
    body: JSON.stringify({
      name: 'Household brokerage',
      settlementAccountId: books.accountId,
    }),
  });
  expect(portfolio.status).toBe(200);
  const viewerTrade = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: workspaceHeaders(viewerCookies, household.id),
    body: JSON.stringify({
      name: 'Viewer brokerage',
      settlementAccountId: books.accountId,
    }),
  });
  expect(viewerTrade.status).toBe(403);

  const profile = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: workspaceHeaders(editorCookies, household.id),
    body: JSON.stringify({ name: 'Household studio' }),
  });
  expect(profile.status).toBe(200);
  const viewerInvoice = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: workspaceHeaders(viewerCookies, household.id),
    body: JSON.stringify({ name: 'Viewer studio' }),
  });
  expect(viewerInvoice.status).toBe(403);

  const merchant = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: workspaceHeaders(editorCookies, household.id),
    body: JSON.stringify({ displayName: 'Household market' }),
  });
  expect(merchant.status).toBe(200);
  const viewerMerchant = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: workspaceHeaders(viewerCookies, household.id),
    body: JSON.stringify({ displayName: 'Viewer market' }),
  });
  expect(viewerMerchant.status).toBe(403);

  const report = await app.request('/api/reports/overview', {
    headers: {
      origin,
      cookie: viewerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(report.status).toBe(200);
  const reportBody = (await report.json()) as { expenseMinor: number };
  expect(reportBody.expenseMinor).toBe(1500);

  const personalReport = await app.request('/api/reports/overview', {
    headers: { origin, cookie: ownerCookies },
  });
  expect(personalReport.status).toBe(200);
  const personalBody = (await personalReport.json()) as {
    expenseMinor: number;
  };
  expect(personalBody.expenseMinor).toBe(0);

  const strangerReport = await app.request('/api/reports/overview', {
    headers: {
      origin,
      cookie: strangerCookies,
      'x-monvra-workspace': household.id,
    },
  });
  expect(strangerReport.status).toBe(403);
});
