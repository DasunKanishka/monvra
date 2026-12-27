-- Manual portfolios, securities, prices, lots, and benchmark series for D1/SQLite.
-- No sample holdings.
CREATE TABLE IF NOT EXISTS "investment_portfolio" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "settlementAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "investmentAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "security" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "ticker" text,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quantityScale" integer NOT NULL DEFAULT 1000000 CHECK ("quantityScale" = 1000000),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "security_user_ticker_idx"
  ON "security" ("userId", "ticker")
  WHERE "ticker" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "security_price" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "effectiveOn" text NOT NULL,
  "numerator" integer NOT NULL CHECK ("numerator" > 0),
  "denominator" integer NOT NULL CHECK ("denominator" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'csv_import')),
  "recordedAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "investment_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text REFERENCES "security" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('buy', 'sell', 'dividend', 'fee', 'split')),
  "tradeOn" text NOT NULL,
  "quantityScale" integer NOT NULL DEFAULT 0 CHECK ("quantityScale" >= 0),
  "cashAmountMinor" integer NOT NULL DEFAULT 0 CHECK ("cashAmountMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "splitNumerator" integer,
  "splitDenominator" integer,
  "journalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "holding_lot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "openedByTransactionId" text NOT NULL REFERENCES "investment_transaction" ("id") ON DELETE CASCADE,
  "originalQuantityScale" integer NOT NULL CHECK ("originalQuantityScale" > 0),
  "remainingQuantityScale" integer NOT NULL CHECK ("remainingQuantityScale" >= 0),
  "remainingCostMinor" integer NOT NULL CHECK ("remainingCostMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "openedOn" text NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_series" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "benchmark_point" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "seriesId" text NOT NULL REFERENCES "benchmark_series" ("id") ON DELETE CASCADE,
  "effectiveOn" text NOT NULL,
  "value" integer NOT NULL CHECK ("value" > 0),
  UNIQUE ("seriesId", "effectiveOn")
);

CREATE INDEX IF NOT EXISTS "investment_portfolio_userId_idx" ON "investment_portfolio" ("userId");
CREATE INDEX IF NOT EXISTS "security_userId_idx" ON "security" ("userId");
CREATE INDEX IF NOT EXISTS "security_price_userId_idx" ON "security_price" ("userId");
CREATE INDEX IF NOT EXISTS "investment_transaction_userId_idx" ON "investment_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "holding_lot_userId_idx" ON "holding_lot" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_series_userId_idx" ON "benchmark_series" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_point_userId_idx" ON "benchmark_point" ("userId");
