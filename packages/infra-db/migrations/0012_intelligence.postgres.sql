-- Merchants, categorisation rules, corrections, and health-score snapshots.
-- No sample merchants or rules.
CREATE TABLE IF NOT EXISTS "merchant" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "displayName" text NOT NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "merchant_alias" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "merchantId" text NOT NULL REFERENCES "merchant" ("id") ON DELETE CASCADE,
  "matchText" text NOT NULL,
  UNIQUE ("userId", "matchText")
);

CREATE TABLE IF NOT EXISTS "categorisation_rule" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "priority" integer NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "categorisation_rule_condition" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "ruleId" text NOT NULL REFERENCES "categorisation_rule" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('payee_equals', 'payee_contains', 'description_equals', 'description_contains', 'account', 'amount_range', 'uncategorised')),
  "matchText" text NOT NULL DEFAULT '',
  "accountId" text REFERENCES "financial_account" ("id") ON DELETE SET NULL,
  "minMinor" bigint,
  "maxMinor" bigint
);

CREATE TABLE IF NOT EXISTS "categorisation_rule_action" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "ruleId" text NOT NULL REFERENCES "categorisation_rule" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('set_merchant', 'set_category', 'add_tag')),
  "merchantId" text REFERENCES "merchant" ("id") ON DELETE SET NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "tagId" text REFERENCES "tag" ("id") ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "transaction_merchant" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "merchantId" text NOT NULL REFERENCES "merchant" ("id") ON DELETE CASCADE,
  UNIQUE ("transactionId")
);

CREATE TABLE IF NOT EXISTS "category_correction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "fromCategoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "toCategoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "health_score_snapshot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "scoredOn" date NOT NULL,
  "scoreBps" integer,
  "explanation" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "merchant_userId_idx" ON "merchant" ("userId");
CREATE INDEX IF NOT EXISTS "merchant_alias_userId_idx" ON "merchant_alias" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_userId_idx" ON "categorisation_rule" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_condition_userId_idx" ON "categorisation_rule_condition" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_action_userId_idx" ON "categorisation_rule_action" ("userId");
CREATE INDEX IF NOT EXISTS "transaction_merchant_userId_idx" ON "transaction_merchant" ("userId");
CREATE INDEX IF NOT EXISTS "category_correction_userId_idx" ON "category_correction" ("userId");
CREATE INDEX IF NOT EXISTS "health_score_snapshot_userId_idx" ON "health_score_snapshot" ("userId");

ALTER TABLE "import_line" ADD COLUMN IF NOT EXISTS "merchantId" text REFERENCES "merchant" ("id") ON DELETE SET NULL;
