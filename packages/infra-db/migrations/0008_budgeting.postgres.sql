-- Budget periods, envelopes, allocations, tags, and watchlists.
-- No sample budgets.
CREATE TABLE IF NOT EXISTS "budget_period" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "startOn" date NOT NULL,
  "endOn" date NOT NULL,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('open', 'closed')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("endOn" >= "startOn")
);

CREATE TABLE IF NOT EXISTS "envelope" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "rolloverMode" text NOT NULL DEFAULT 'none' CHECK ("rolloverMode" IN ('none', 'positive', 'positive_and_negative')),
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "budget_allocation" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "periodId" text NOT NULL REFERENCES "budget_period" ("id") ON DELETE CASCADE,
  "envelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "allocatedMinor" bigint NOT NULL CHECK ("allocatedMinor" >= 0),
  "rolloverMinor" bigint NOT NULL DEFAULT 0,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  UNIQUE ("periodId", "envelopeId")
);

CREATE TABLE IF NOT EXISTS "envelope_transfer" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "periodId" text NOT NULL REFERENCES "budget_period" ("id") ON DELETE CASCADE,
  "fromEnvelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "toEnvelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "tag" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId", "name")
);

CREATE TABLE IF NOT EXISTS "transaction_tag" (
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "tagId" text NOT NULL REFERENCES "tag" ("id") ON DELETE CASCADE,
  PRIMARY KEY ("transactionId", "tagId")
);

CREATE TABLE IF NOT EXISTS "watchlist" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "tagId" text REFERENCES "tag" ("id") ON DELETE SET NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "payee" text,
  "periodAmountMinor" bigint CHECK ("periodAmountMinor" IS NULL OR "periodAmountMinor" >= 0),
  "currency" text REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "budget_period_userId_idx" ON "budget_period" ("userId");
CREATE INDEX IF NOT EXISTS "envelope_userId_idx" ON "envelope" ("userId");
CREATE INDEX IF NOT EXISTS "budget_allocation_userId_idx" ON "budget_allocation" ("userId");
CREATE INDEX IF NOT EXISTS "envelope_transfer_userId_idx" ON "envelope_transfer" ("userId");
CREATE INDEX IF NOT EXISTS "tag_userId_idx" ON "tag" ("userId");
CREATE INDEX IF NOT EXISTS "watchlist_userId_idx" ON "watchlist" ("userId");
