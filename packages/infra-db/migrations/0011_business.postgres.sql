-- Business profiles, clients, invoices, mileage, and tax-rate tables.
-- No sample clients or invoices.
CREATE TABLE IF NOT EXISTS "business_profile" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "notes" text NOT NULL DEFAULT '',
  "defaultCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_account_link" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  UNIQUE ("financialAccountId")
);

CREATE TABLE IF NOT EXISTS "business_client" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "contactNote" text NOT NULL DEFAULT '',
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_invoice" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "clientId" text NOT NULL REFERENCES "business_client" ("id") ON DELETE RESTRICT,
  "issuedOn" date NOT NULL,
  "dueOn" date,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "totalMinor" bigint NOT NULL CHECK ("totalMinor" > 0),
  "status" text NOT NULL CHECK ("status" IN ('draft', 'sent', 'paid', 'void')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_invoice_line" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "invoiceId" text NOT NULL REFERENCES "business_invoice" ("id") ON DELETE CASCADE,
  "description" text NOT NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0)
);

CREATE TABLE IF NOT EXISTS "mileage_record" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "tripOn" date NOT NULL,
  "distanceMetres" bigint NOT NULL CHECK ("distanceMetres" > 0),
  "purpose" text NOT NULL,
  "clientId" text REFERENCES "business_client" ("id") ON DELETE SET NULL,
  "rateMinorPerKilometre" bigint CHECK ("rateMinorPerKilometre" IS NULL OR "rateMinorPerKilometre" > 0),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "tax_rate_table" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "jurisdiction" text NOT NULL,
  "yearOfAssessment" text NOT NULL,
  "effectiveOn" date NOT NULL,
  "sourceCitation" text NOT NULL,
  "personalReliefMinor" bigint NOT NULL CHECK ("personalReliefMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId", "yearOfAssessment")
);

CREATE TABLE IF NOT EXISTS "tax_rate_band" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "taxRateTableId" text NOT NULL REFERENCES "tax_rate_table" ("id") ON DELETE CASCADE,
  "thresholdMinor" bigint NOT NULL CHECK ("thresholdMinor" >= 0),
  "rateBps" integer NOT NULL CHECK ("rateBps" >= 0)
);

CREATE INDEX IF NOT EXISTS "business_profile_userId_idx" ON "business_profile" ("userId");
CREATE INDEX IF NOT EXISTS "business_account_link_userId_idx" ON "business_account_link" ("userId");
CREATE INDEX IF NOT EXISTS "business_client_userId_idx" ON "business_client" ("userId");
CREATE INDEX IF NOT EXISTS "business_invoice_userId_idx" ON "business_invoice" ("userId");
CREATE INDEX IF NOT EXISTS "business_invoice_line_userId_idx" ON "business_invoice_line" ("userId");
CREATE INDEX IF NOT EXISTS "mileage_record_userId_idx" ON "mileage_record" ("userId");
CREATE INDEX IF NOT EXISTS "tax_rate_table_userId_idx" ON "tax_rate_table" ("userId");
CREATE INDEX IF NOT EXISTS "tax_rate_band_userId_idx" ON "tax_rate_band" ("userId");
