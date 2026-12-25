import { expect, test } from 'vitest';
import { createApp } from './app.js';

test('GET /health returns the foundation health payload', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'down' },
  });

  const response = await app.request('/health');

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ok: true,
    service: 'monvra-api',
    persistence: 'down',
  });
});

test('developer-platform requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const listed = await app.request('/api/developer-platform/keys');
  const accounts = await app.request('/api/v1/ledger/accounts');

  expect(listed.status).toBe(401);
  expect(accounts.status).toBe(401);
});

test('household requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const listed = await app.request('/api/workspaces');
  const created = await app.request('/api/households', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Home' }),
  });

  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('reporting requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const overview = await app.request('/api/reports/overview');
  const download = await app.request('/api/reports/download.json');

  expect(overview.status).toBe(401);
  expect(download.status).toBe(401);
});

test('intelligence requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const listed = await app.request('/api/intelligence/merchants');
  const created = await app.request('/api/intelligence/merchants', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: 'Corner stall' }),
  });

  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('business requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const listed = await app.request('/api/business/profiles');
  const created = await app.request('/api/business/profiles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Studio' }),
  });

  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('investment requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const listed = await app.request('/api/investments/portfolios');
  const created = await app.request('/api/investments/portfolios', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Brokerage',
      settlementAccountId: 'cash-1',
    }),
  });

  expect(listed.status).toBe(401);
  expect(created.status).toBe(401);
});

test('planning requests fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const listed = await app.request('/api/planning/bills');
  const recurrence = await app.request('/api/planning/recurrence');
  const created = await app.request('/api/planning/bills', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Rent',
      expectedAmountMinor: 25000,
      cadence: 'monthly',
      nextDueOn: '2026-12-24',
    }),
  });

  expect(listed.status).toBe(401);
  expect(recurrence.status).toBe(401);
  expect(created.status).toBe(401);
});

test('budget tag assignment and exclusion fail closed without auth', async () => {
  const app = createApp({
    env: { MONVRA_ENV: 'test' },
    persistence: { health: async () => 'up' },
  });

  const tagged = await app.request('/api/budget/transactions/tx-1/tags', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tagId: 'tag-1' }),
  });
  const excluded = await app.request('/api/ledger/transactions/tx-1/budget', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ excludedFromBudget: true }),
  });

  expect(tagged.status).toBe(401);
  expect(excluded.status).toBe(401);
});
