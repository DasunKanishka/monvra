-- Statement import batches, preview lines, saved CSV maps, and import origin.
-- No sample books.
ALTER TABLE "ledger_transaction"
  ADD COLUMN IF NOT EXISTS "importBatchId" text,
  ADD COLUMN IF NOT EXISTS "importFingerprint" text,
  ADD COLUMN IF NOT EXISTS "rawDescription" text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS "ledger_transaction_importFingerprint_uidx"
  ON "ledger_transaction" ("financialAccountId", "importFingerprint")
  WHERE "importFingerprint" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "import_batch" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "fileHash" text NOT NULL,
  "parser" text NOT NULL CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940')),
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded')),
  "warnings" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "import_line" (
  "id" text PRIMARY KEY,
  "batchId" text NOT NULL REFERENCES "import_batch" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "sourceRow" integer NOT NULL CHECK ("sourceRow" > 0),
  "rawDescription" text NOT NULL,
  "postedOn" date NOT NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" <> 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "fingerprint" text NOT NULL,
  "skipped" boolean NOT NULL DEFAULT false,
  "duplicate" boolean NOT NULL DEFAULT false,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "import_mapping" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "dateColumn" text NOT NULL,
  "amountColumn" text NOT NULL,
  "descriptionColumn" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "import_batch_userId_idx" ON "import_batch" ("userId");
CREATE INDEX IF NOT EXISTS "import_line_batchId_idx" ON "import_line" ("batchId");
CREATE INDEX IF NOT EXISTS "import_mapping_userId_idx" ON "import_mapping" ("userId");
