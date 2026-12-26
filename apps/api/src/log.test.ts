import { expect, test, vi } from 'vitest';
import { createApp } from './app.js';
import { redactLogFields, redactLogText } from './log.js';

test('redacts tokens and credentials from log fields', () => {
  expect(
    redactLogFields({
      authorization: 'Bearer secret-token',
      password: 'hunter2',
      path: '/health',
    }),
  ).toEqual({
    authorization: '[redacted]',
    password: '[redacted]',
    path: '/health',
  });
});

test('redacts TOTP secrets, backup codes, and inline credentials', () => {
  expect(
    redactLogFields({
      totpSecret: 'JBSWY3DPEHPK3PXP',
      backupCodes: 'aaaa-bbbb',
      cookie: 'better-auth.session_token=abc',
    }),
  ).toEqual({
    totpSecret: '[redacted]',
    backupCodes: '[redacted]',
    cookie: '[redacted]',
  });
  expect(redactLogText('password=correct-horse-battery token=abc')).toBe(
    'password=[redacted] token=[redacted]',
  );
});

test('redacts payees, notes, balances, and posting amounts from log fields', () => {
  expect(
    redactLogFields({
      payee: 'Market',
      notes: 'weekly shop',
      balanceMinor: 125000,
      amountMinor: 25000,
      action: 'transaction.post',
    }),
  ).toEqual({
    payee: '[redacted]',
    notes: '[redacted]',
    balanceMinor: '[redacted]',
    amountMinor: '[redacted]',
    action: 'transaction.post',
  });
});

test('redacts budget allocation amounts and tag names from log fields', () => {
  expect(
    redactLogFields({
      allocatedMinor: 10000,
      rolloverMinor: 500,
      tagName: 'market',
      action: 'budget.allocate',
    }),
  ).toEqual({
    allocatedMinor: '[redacted]',
    rolloverMinor: '[redacted]',
    tagName: '[redacted]',
    action: 'budget.allocate',
  });
});

test('redacts planning commitment names from log fields', () => {
  expect(
    redactLogFields({
      billName: 'Rent',
      goalName: 'Emergency',
      loanName: 'Scooter',
      action: 'planning.bill.create',
    }),
  ).toEqual({
    billName: '[redacted]',
    goalName: '[redacted]',
    loanName: '[redacted]',
    action: 'planning.bill.create',
  });
});

test('redacts card payoff names and rates from log fields', () => {
  expect(
    redactLogFields({
      cardName: 'Visa',
      rateNumerator: 12,
      rateDenominator: 100,
      extraMinor: 5000,
      remainingPrincipalMinor: 120000,
      action: 'planning.payoff.card_terms',
    }),
  ).toEqual({
    cardName: '[redacted]',
    rateNumerator: '[redacted]',
    rateDenominator: '[redacted]',
    extraMinor: '[redacted]',
    remainingPrincipalMinor: '[redacted]',
    action: 'planning.payoff.card_terms',
  });
});

test('redacts scenario names and pots from log fields', () => {
  expect(
    redactLogFields({
      scenarioName: 'House',
      startPotMinor: 80_000,
      returnBps: 400,
      volatilityBps: 1_200,
      inflationBps: 500,
      action: 'planning.scenario.save',
    }),
  ).toEqual({
    scenarioName: '[redacted]',
    startPotMinor: '[redacted]',
    returnBps: '[redacted]',
    volatilityBps: '[redacted]',
    inflationBps: '[redacted]',
    action: 'planning.scenario.save',
  });
});

test('redacts investment names, tickers, quantities, and prices from log fields', () => {
  expect(
    redactLogFields({
      securityName: 'Example share',
      ticker: 'EXPL',
      quantityScale: 1000000,
      price: '10.50',
      action: 'investments.buy',
    }),
  ).toEqual({
    securityName: '[redacted]',
    ticker: '[redacted]',
    quantityScale: '[redacted]',
    price: '[redacted]',
    action: 'investments.buy',
  });
});

test('redacts business names, client names, and mileage purposes from log fields', () => {
  expect(
    redactLogFields({
      businessName: 'Studio',
      clientName: 'Acme',
      invoiceNote: 'December work',
      mileagePurpose: 'Client visit',
      contactNote: 'accounts@example.com',
      action: 'business.invoice.create',
    }),
  ).toEqual({
    businessName: '[redacted]',
    clientName: '[redacted]',
    invoiceNote: '[redacted]',
    mileagePurpose: '[redacted]',
    contactNote: '[redacted]',
    action: 'business.invoice.create',
  });
});

test('redacts merchant names, rule text, and assistant questions from log fields', () => {
  expect(
    redactLogFields({
      merchantName: 'Corner stall',
      displayName: 'Corner stall',
      ruleText: 'payee contains stall',
      assistantQuestion: 'safe to spend',
      matchText: 'corner stall',
      action: 'merchant.create',
    }),
  ).toEqual({
    merchantName: '[redacted]',
    displayName: '[redacted]',
    ruleText: '[redacted]',
    assistantQuestion: '[redacted]',
    matchText: '[redacted]',
    action: 'merchant.create',
  });
});

test('redacts category names and report totals from log fields', () => {
  expect(
    redactLogFields({
      categoryName: 'Food',
      reportTotal: 2500,
      incomeMinor: 10000,
      expenseMinor: 2500,
      netMinor: 7500,
      spentMinor: 2500,
      action: 'report.read',
    }),
  ).toEqual({
    categoryName: '[redacted]',
    reportTotal: '[redacted]',
    incomeMinor: '[redacted]',
    expenseMinor: '[redacted]',
    netMinor: '[redacted]',
    spentMinor: '[redacted]',
    action: 'report.read',
  });
});

test('redacts household names, invitee emails, invite tokens, and comment bodies', () => {
  expect(
    redactLogFields({
      householdName: 'Home',
      workspaceName: 'Home',
      inviteeEmail: 'member@example.com',
      inviteToken: 'abc123',
      commentBody: 'paid together',
      apiKey: 'mvk_secret',
      signingSecret: 'hook-secret',
      action: 'household.invite',
    }),
  ).toEqual({
    householdName: '[redacted]',
    workspaceName: '[redacted]',
    inviteeEmail: '[redacted]',
    inviteToken: '[redacted]',
    commentBody: '[redacted]',
    apiKey: '[redacted]',
    signingSecret: '[redacted]',
    action: 'household.invite',
  });
});

test('redacts statement bodies from log fields', () => {
  expect(
    redactLogFields({
      contents: 'Date,Amount,Description\n2026-12-23,-25.00,Market',
      statement: 'OFXHEADER',
      rawDescription: 'Market',
      batchId: 'batch-1',
    }),
  ).toEqual({
    contents: '[redacted]',
    statement: '[redacted]',
    rawDescription: '[redacted]',
    batchId: 'batch-1',
  });
});

test('request logs use generated IDs and route patterns without private data', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const app = createApp({
      env: { MONVRA_ENV: 'test' },
      persistence: { health: async () => 'up' },
    });
    app.get('/api/test/:id', (c) => c.json({ ok: true }));
    const first = await app.request(
      '/api/sessions/private-session-id/revoke?amount=98765',
      {
        method: 'POST',
        headers: {
          cookie: 'session=private-cookie',
          'x-request-id': 'client-supplied-id',
        },
        body: 'private financial body',
      },
    );
    const second = await app.request('/api/test/private-id?secret=hidden');
    const unknown = await app.request('/api/private-unknown');

    const entries = info.mock.calls
      .map(([value]) => JSON.parse(String(value)) as Record<string, unknown>)
      .filter((entry) => entry.message === 'request');
    expect(entries).toHaveLength(3);
    const id = first.headers.get('x-request-id');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(id).not.toBe(second.headers.get('x-request-id'));
    expect(entries[1]).toMatchObject({
      requestId: second.headers.get('x-request-id'),
      route: '/api/test/:id',
      status: 200,
      durationMs: expect.any(Number),
    });
    expect(entries[2]).toMatchObject({
      requestId: unknown.headers.get('x-request-id'),
      route: 'unmatched',
      status: 404,
    });
    const logged = JSON.stringify(entries);
    for (const value of [
      'private-session-id',
      '98765',
      'private-cookie',
      'private financial body',
      'private-id',
      'hidden',
      'private-unknown',
      'client-supplied-id',
    ]) {
      expect(logged).not.toContain(value);
    }
  } finally {
    info.mockRestore();
  }
});

test('unexpected errors return and log only generic details', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const app = createApp({
      env: { MONVRA_ENV: 'test' },
      persistence: {
        health: async () => {
          throw new Error('private database details');
        },
      },
    });
    const response = await app.request('/health');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: 'internal_error',
        message: 'An unexpected error occurred',
      },
    });
    expect(response.headers.get('x-request-id')).toBeTruthy();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(
      JSON.stringify([...info.mock.calls, ...error.mock.calls]),
    ).not.toContain('private database details');
  } finally {
    info.mockRestore();
    error.mockRestore();
  }
});
