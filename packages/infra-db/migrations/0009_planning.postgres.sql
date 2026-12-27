-- Recurring bills, occurrences, savings goals, and loans.
-- No sample schedules.
CREATE TABLE IF NOT EXISTS "recurring_bill" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "expectedAmountMinor" bigint NOT NULL CHECK ("expectedAmountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "cadence" text NOT NULL CHECK ("cadence" IN ('weekly', 'monthly', 'yearly')),
  "nextDueOn" date NOT NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "sourceAccountId" text REFERENCES "financial_account" ("id") ON DELETE SET NULL,
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "bill_occurrence" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "billId" text NOT NULL REFERENCES "recurring_bill" ("id") ON DELETE CASCADE,
  "dueOn" date NOT NULL,
  "expectedAmountMinor" bigint NOT NULL CHECK ("expectedAmountMinor" > 0),
  "status" text NOT NULL CHECK ("status" IN ('unpaid', 'paid', 'skipped')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  UNIQUE ("billId", "dueOn")
);

CREATE TABLE IF NOT EXISTS "savings_goal" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "targetAmountMinor" bigint NOT NULL CHECK ("targetAmountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "targetOn" date,
  "plannedContributionMinor" bigint NOT NULL CHECK ("plannedContributionMinor" >= 0),
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "goal_contribution" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "goalId" text NOT NULL REFERENCES "savings_goal" ("id") ON DELETE CASCADE,
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "loan" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "principalMinor" bigint NOT NULL CHECK ("principalMinor" > 0),
  "remainingPrincipalMinor" bigint NOT NULL CHECK ("remainingPrincipalMinor" >= 0),
  "rateNumerator" bigint NOT NULL CHECK ("rateNumerator" >= 0),
  "rateDenominator" bigint NOT NULL CHECK ("rateDenominator" > 0),
  "paymentMinor" bigint NOT NULL CHECK ("paymentMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "nextDueOn" date NOT NULL,
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "loan_payment" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "loanId" text NOT NULL REFERENCES "loan" ("id") ON DELETE CASCADE,
  "dueOn" date NOT NULL,
  "paymentMinor" bigint NOT NULL CHECK ("paymentMinor" > 0),
  "principalPortionMinor" bigint NOT NULL CHECK ("principalPortionMinor" >= 0),
  "interestPortionMinor" bigint NOT NULL CHECK ("interestPortionMinor" >= 0),
  "status" text NOT NULL CHECK ("status" IN ('unpaid', 'paid', 'skipped')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  UNIQUE ("loanId", "dueOn")
);

CREATE INDEX IF NOT EXISTS "recurring_bill_userId_idx" ON "recurring_bill" ("userId");
CREATE INDEX IF NOT EXISTS "bill_occurrence_userId_idx" ON "bill_occurrence" ("userId");
CREATE INDEX IF NOT EXISTS "savings_goal_userId_idx" ON "savings_goal" ("userId");
CREATE INDEX IF NOT EXISTS "goal_contribution_userId_idx" ON "goal_contribution" ("userId");
CREATE INDEX IF NOT EXISTS "loan_userId_idx" ON "loan" ("userId");
CREATE INDEX IF NOT EXISTS "loan_payment_userId_idx" ON "loan_payment" ("userId");
