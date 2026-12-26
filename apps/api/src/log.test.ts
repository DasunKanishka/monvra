import { expect, test } from 'vitest';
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
