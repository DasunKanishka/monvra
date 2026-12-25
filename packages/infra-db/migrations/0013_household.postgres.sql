-- Households, memberships, invitations, comments, and workspace backfill.

-- No sample households.

CREATE TABLE IF NOT EXISTS "workspace" (
  "id" text PRIMARY KEY,
  "kind" text NOT NULL CHECK ("kind" IN ('personal', 'household')),
  "name" text NOT NULL,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "workspace_personal_owner_uidx"
  ON "workspace" ("ownerUserId")
  WHERE "kind" = 'personal';

CREATE TABLE IF NOT EXISTS "workspace_membership" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "role" text NOT NULL CHECK ("role" IN ('owner', 'administrator', 'editor', 'viewer')),
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("workspaceId", "userId")
);

CREATE TABLE IF NOT EXISTS "workspace_invitation" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "inviteeEmail" text NOT NULL,
  "role" text NOT NULL CHECK ("role" IN ('administrator', 'editor', 'viewer')),
  "tokenHash" text NOT NULL UNIQUE,
  "expiresAt" timestamptz NOT NULL,
  "acceptedAt" timestamptz,
  "revokedAt" timestamptz,
  "invitedByUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "transaction_comment" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "authorUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "workspace_ownerUserId_idx" ON "workspace" ("ownerUserId");

CREATE INDEX IF NOT EXISTS "workspace_membership_userId_idx" ON "workspace_membership" ("userId");

CREATE INDEX IF NOT EXISTS "workspace_invitation_workspaceId_idx" ON "workspace_invitation" ("workspaceId");

CREATE INDEX IF NOT EXISTS "transaction_comment_transactionId_idx" ON "transaction_comment" ("transactionId");

INSERT INTO "workspace" (id, kind, name, "ownerUserId")
SELECT 'personal-' || id, 'personal', 'Personal', id FROM "user"
ON CONFLICT (id) DO NOTHING;

INSERT INTO "workspace_membership" (id, "workspaceId", "userId", role)
SELECT 'membership-personal-' || id, 'personal-' || id, id, 'owner' FROM "user"
ON CONFLICT ("workspaceId", "userId") DO NOTHING;

ALTER TABLE "ledger_account" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "ledger_account" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "ledger_account_workspaceId_idx" ON "ledger_account" ("workspaceId");

ALTER TABLE "financial_account" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "financial_account" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "financial_account_workspaceId_idx" ON "financial_account" ("workspaceId");

ALTER TABLE "category" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "category" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "category_workspaceId_idx" ON "category" ("workspaceId");

ALTER TABLE "journal_entry" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "journal_entry" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "journal_entry_workspaceId_idx" ON "journal_entry" ("workspaceId");

ALTER TABLE "ledger_transaction" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "ledger_transaction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "ledger_transaction_workspaceId_idx" ON "ledger_transaction" ("workspaceId");

ALTER TABLE "reconciliation_session" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "reconciliation_session" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "reconciliation_session_workspaceId_idx" ON "reconciliation_session" ("workspaceId");

ALTER TABLE "audit_event" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "audit_event" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "audit_event_workspaceId_idx" ON "audit_event" ("workspaceId");

ALTER TABLE "import_batch" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_batch" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_batch_workspaceId_idx" ON "import_batch" ("workspaceId");

ALTER TABLE "import_line" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_line" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_line_workspaceId_idx" ON "import_line" ("workspaceId");

ALTER TABLE "import_mapping" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_mapping" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_mapping_workspaceId_idx" ON "import_mapping" ("workspaceId");

ALTER TABLE "budget_period" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "budget_period" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "budget_period_workspaceId_idx" ON "budget_period" ("workspaceId");

ALTER TABLE "envelope" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "envelope" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "envelope_workspaceId_idx" ON "envelope" ("workspaceId");

ALTER TABLE "budget_allocation" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "budget_allocation" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "budget_allocation_workspaceId_idx" ON "budget_allocation" ("workspaceId");

ALTER TABLE "envelope_transfer" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "envelope_transfer" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "envelope_transfer_workspaceId_idx" ON "envelope_transfer" ("workspaceId");

ALTER TABLE "tag" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tag" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tag_workspaceId_idx" ON "tag" ("workspaceId");

ALTER TABLE "transaction_tag" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "transaction_tag" AS tt
SET "workspaceId" = t."workspaceId"
FROM "tag" AS t
WHERE t.id = tt."tagId" AND tt."workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "transaction_tag_workspaceId_idx" ON "transaction_tag" ("workspaceId");

ALTER TABLE "watchlist" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "watchlist" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "watchlist_workspaceId_idx" ON "watchlist" ("workspaceId");

ALTER TABLE "recurring_bill" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "recurring_bill" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "recurring_bill_workspaceId_idx" ON "recurring_bill" ("workspaceId");

ALTER TABLE "bill_occurrence" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "bill_occurrence" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "bill_occurrence_workspaceId_idx" ON "bill_occurrence" ("workspaceId");

ALTER TABLE "savings_goal" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "savings_goal" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "savings_goal_workspaceId_idx" ON "savings_goal" ("workspaceId");

ALTER TABLE "goal_contribution" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "goal_contribution" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "goal_contribution_workspaceId_idx" ON "goal_contribution" ("workspaceId");

ALTER TABLE "loan" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "loan" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "loan_workspaceId_idx" ON "loan" ("workspaceId");

ALTER TABLE "loan_payment" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "loan_payment" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "loan_payment_workspaceId_idx" ON "loan_payment" ("workspaceId");

ALTER TABLE "investment_portfolio" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "investment_portfolio" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "investment_portfolio_workspaceId_idx" ON "investment_portfolio" ("workspaceId");

ALTER TABLE "security" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "security" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "security_workspaceId_idx" ON "security" ("workspaceId");

ALTER TABLE "security_price" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "security_price" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "security_price_workspaceId_idx" ON "security_price" ("workspaceId");

ALTER TABLE "investment_transaction" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "investment_transaction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "investment_transaction_workspaceId_idx" ON "investment_transaction" ("workspaceId");

ALTER TABLE "holding_lot" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "holding_lot" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "holding_lot_workspaceId_idx" ON "holding_lot" ("workspaceId");

ALTER TABLE "benchmark_series" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "benchmark_series" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "benchmark_series_workspaceId_idx" ON "benchmark_series" ("workspaceId");

ALTER TABLE "benchmark_point" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "benchmark_point" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "benchmark_point_workspaceId_idx" ON "benchmark_point" ("workspaceId");

ALTER TABLE "business_profile" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_profile" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_profile_workspaceId_idx" ON "business_profile" ("workspaceId");

ALTER TABLE "business_account_link" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_account_link" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_account_link_workspaceId_idx" ON "business_account_link" ("workspaceId");

ALTER TABLE "business_client" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_client" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_client_workspaceId_idx" ON "business_client" ("workspaceId");

ALTER TABLE "business_invoice" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_invoice" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_invoice_workspaceId_idx" ON "business_invoice" ("workspaceId");

ALTER TABLE "business_invoice_line" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_invoice_line" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_invoice_line_workspaceId_idx" ON "business_invoice_line" ("workspaceId");

ALTER TABLE "mileage_record" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "mileage_record" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "mileage_record_workspaceId_idx" ON "mileage_record" ("workspaceId");

ALTER TABLE "tax_rate_table" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tax_rate_table" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tax_rate_table_workspaceId_idx" ON "tax_rate_table" ("workspaceId");

ALTER TABLE "tax_rate_band" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tax_rate_band" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tax_rate_band_workspaceId_idx" ON "tax_rate_band" ("workspaceId");

ALTER TABLE "merchant" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "merchant" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "merchant_workspaceId_idx" ON "merchant" ("workspaceId");

ALTER TABLE "merchant_alias" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "merchant_alias" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "merchant_alias_workspaceId_idx" ON "merchant_alias" ("workspaceId");

ALTER TABLE "categorisation_rule" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_workspaceId_idx" ON "categorisation_rule" ("workspaceId");

ALTER TABLE "categorisation_rule_condition" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule_condition" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_condition_workspaceId_idx" ON "categorisation_rule_condition" ("workspaceId");

ALTER TABLE "categorisation_rule_action" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule_action" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_action_workspaceId_idx" ON "categorisation_rule_action" ("workspaceId");

ALTER TABLE "transaction_merchant" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "transaction_merchant" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "transaction_merchant_workspaceId_idx" ON "transaction_merchant" ("workspaceId");

ALTER TABLE "category_correction" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "category_correction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "category_correction_workspaceId_idx" ON "category_correction" ("workspaceId");

ALTER TABLE "health_score_snapshot" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "health_score_snapshot" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "health_score_snapshot_workspaceId_idx" ON "health_score_snapshot" ("workspaceId");
