-- Manual portfolios, securities, prices, lots, and benchmark series.
-- No sample holdings.
CREATE TABLE IF NOT EXISTS "investment_portfolio" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "settlementAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "investmentAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "security" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "ticker" text,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quantityScale" bigint NOT NULL DEFAULT 1000000 CHECK ("quantityScale" = 1000000),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "security_user_ticker_idx"
  ON "security" ("userId", "ticker")
  WHERE "ticker" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "security_price" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "effectiveOn" date NOT NULL,
  "numerator" bigint NOT NULL CHECK ("numerator" > 0),
  "denominator" bigint NOT NULL CHECK ("denominator" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'csv_import')),
  "recordedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "investment_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text REFERENCES "security" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('buy', 'sell', 'dividend', 'fee', 'split')),
  "tradeOn" date NOT NULL,
  "quantityScale" bigint NOT NULL DEFAULT 0 CHECK ("quantityScale" >= 0),
  "cashAmountMinor" bigint NOT NULL DEFAULT 0 CHECK ("cashAmountMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "splitNumerator" bigint,
  "splitDenominator" bigint,
  "journalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "holding_lot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "openedByTransactionId" text NOT NULL REFERENCES "investment_transaction" ("id") ON DELETE CASCADE,
  "originalQuantityScale" bigint NOT NULL CHECK ("originalQuantityScale" > 0),
  "remainingQuantityScale" bigint NOT NULL CHECK ("remainingQuantityScale" >= 0),
  "remainingCostMinor" bigint NOT NULL CHECK ("remainingCostMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "openedOn" date NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_series" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "benchmark_point" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "seriesId" text NOT NULL REFERENCES "benchmark_series" ("id") ON DELETE CASCADE,
  "effectiveOn" date NOT NULL,
  "value" bigint NOT NULL CHECK ("value" > 0),
  UNIQUE ("seriesId", "effectiveOn")
);

CREATE INDEX IF NOT EXISTS "investment_portfolio_userId_idx" ON "investment_portfolio" ("userId");
CREATE INDEX IF NOT EXISTS "security_userId_idx" ON "security" ("userId");
CREATE INDEX IF NOT EXISTS "security_price_userId_idx" ON "security_price" ("userId");
CREATE INDEX IF NOT EXISTS "investment_transaction_userId_idx" ON "investment_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "holding_lot_userId_idx" ON "holding_lot" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_series_userId_idx" ON "benchmark_series" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_point_userId_idx" ON "benchmark_point" ("userId");
