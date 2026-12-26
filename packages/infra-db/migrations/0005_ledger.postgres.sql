-- Ledger accounts, journals, transactions, reconciliation, and audit.
-- No sample books.
CREATE TABLE IF NOT EXISTS "ledger_account" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('asset', 'liability', 'equity', 'income', 'expense')),
  "system" boolean NOT NULL DEFAULT false,
  "systemKey" text,
  "currency" text REFERENCES "currency" ("code"),
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "financial_account" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('bank', 'cash', 'credit_card')),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "category" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('income', 'expense')),
  "parentId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "journal_entry" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('draft', 'posted', 'reversed')),
  "source" text NOT NULL,
  "memo" text NOT NULL DEFAULT '',
  "fxBaseCurrency" text REFERENCES "currency" ("code"),
  "fxQuoteCurrency" text REFERENCES "currency" ("code"),
  "fxNumerator" bigint CHECK ("fxNumerator" IS NULL OR "fxNumerator" > 0),
  "fxDenominator" bigint CHECK ("fxDenominator" IS NULL OR "fxDenominator" > 0),
  "fxSource" text CHECK ("fxSource" IS NULL OR "fxSource" IN ('manual', 'user_override')),
  "fxEffectiveOn" date,
  "reversedByJournalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "posting" (
  "id" text PRIMARY KEY,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "direction" text NOT NULL CHECK ("direction" IN ('debit', 'credit')),
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);

CREATE TABLE IF NOT EXISTS "ledger_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "payee" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "originalAmountMinor" bigint NOT NULL CHECK ("originalAmountMinor" > 0),
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transferId" text,
  "cleared" boolean NOT NULL DEFAULT false,
  "excludedFromBudget" boolean NOT NULL DEFAULT false,
  "excludedFromReport" boolean NOT NULL DEFAULT false,
  "reversed" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ledger_transaction_split" (
  "id" text PRIMARY KEY,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "categoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);

CREATE TABLE IF NOT EXISTS "reconciliation_session" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "statementDate" date NOT NULL,
  "statementBalanceMinor" bigint NOT NULL,
  "statementCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('open', 'finished')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "audit_event" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "actor" text NOT NULL,
  "action" text NOT NULL,
  "entityType" text NOT NULL,
  "entityId" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "ledger_account_userId_idx" ON "ledger_account" ("userId");
CREATE INDEX IF NOT EXISTS "financial_account_userId_idx" ON "financial_account" ("userId");
CREATE INDEX IF NOT EXISTS "category_userId_idx" ON "category" ("userId");
CREATE INDEX IF NOT EXISTS "journal_entry_userId_idx" ON "journal_entry" ("userId");
CREATE INDEX IF NOT EXISTS "posting_journalId_idx" ON "posting" ("journalId");
CREATE INDEX IF NOT EXISTS "ledger_transaction_userId_idx" ON "ledger_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "reconciliation_session_userId_idx" ON "reconciliation_session" ("userId");
CREATE INDEX IF NOT EXISTS "audit_event_userId_idx" ON "audit_event" ("userId");
