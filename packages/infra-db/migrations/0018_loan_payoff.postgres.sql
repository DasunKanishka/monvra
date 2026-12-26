-- Credit-card payoff terms. Plans stay derived.
-- No sample terms.

CREATE TABLE IF NOT EXISTS "card_payoff_term" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "rateNumerator" bigint NOT NULL CHECK ("rateNumerator" >= 0),
  "rateDenominator" bigint NOT NULL CHECK ("rateDenominator" > 0),
  "minimumPaymentMinor" bigint NOT NULL CHECK ("minimumPaymentMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "nextDueOn" date NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("workspaceId", "financialAccountId")
);

CREATE INDEX IF NOT EXISTS "card_payoff_term_userId_idx" ON "card_payoff_term" ("userId");
CREATE INDEX IF NOT EXISTS "card_payoff_term_workspaceId_idx" ON "card_payoff_term" ("workspaceId");
