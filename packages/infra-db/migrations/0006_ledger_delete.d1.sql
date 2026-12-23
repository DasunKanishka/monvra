-- SQLite cannot alter foreign keys in place. Recreate the constrained tables.
PRAGMA foreign_keys=OFF;

CREATE TABLE IF NOT EXISTS "posting_new" (
  "id" text PRIMARY KEY,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "direction" text NOT NULL CHECK ("direction" IN ('debit', 'credit')),
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);
INSERT INTO "posting_new" SELECT * FROM "posting";
DROP TABLE "posting";
ALTER TABLE "posting_new" RENAME TO "posting";
CREATE INDEX IF NOT EXISTS "posting_journalId_idx" ON "posting" ("journalId");

CREATE TABLE IF NOT EXISTS "ledger_transaction_new" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "payee" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "originalAmountMinor" integer NOT NULL CHECK ("originalAmountMinor" > 0),
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transferId" text,
  "cleared" integer NOT NULL DEFAULT 0,
  "excludedFromBudget" integer NOT NULL DEFAULT 0,
  "excludedFromReport" integer NOT NULL DEFAULT 0,
  "reversed" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "ledger_transaction_new" SELECT * FROM "ledger_transaction";
DROP TABLE "ledger_transaction";
ALTER TABLE "ledger_transaction_new" RENAME TO "ledger_transaction";
CREATE INDEX IF NOT EXISTS "ledger_transaction_userId_idx" ON "ledger_transaction" ("userId");

CREATE TABLE IF NOT EXISTS "ledger_transaction_split_new" (
  "id" text PRIMARY KEY,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "categoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);
INSERT INTO "ledger_transaction_split_new" SELECT * FROM "ledger_transaction_split";
DROP TABLE "ledger_transaction_split";
ALTER TABLE "ledger_transaction_split_new" RENAME TO "ledger_transaction_split";

CREATE TABLE IF NOT EXISTS "journal_entry_new" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "date" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('draft', 'posted', 'reversed')),
  "source" text NOT NULL,
  "memo" text NOT NULL DEFAULT '',
  "fxBaseCurrency" text REFERENCES "currency" ("code"),
  "fxQuoteCurrency" text REFERENCES "currency" ("code"),
  "fxNumerator" integer CHECK ("fxNumerator" IS NULL OR "fxNumerator" > 0),
  "fxDenominator" integer CHECK ("fxDenominator" IS NULL OR "fxDenominator" > 0),
  "fxSource" text CHECK ("fxSource" IS NULL OR "fxSource" IN ('manual', 'user_override')),
  "fxEffectiveOn" text,
  "reversedByJournalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "journal_entry_new" SELECT * FROM "journal_entry";
DROP TABLE "journal_entry";
ALTER TABLE "journal_entry_new" RENAME TO "journal_entry";
CREATE INDEX IF NOT EXISTS "journal_entry_userId_idx" ON "journal_entry" ("userId");

PRAGMA foreign_keys=ON;
