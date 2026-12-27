-- Long-term scenario inputs and seed. Path results stay derived.
-- No sample scenarios.

CREATE TABLE IF NOT EXISTS "long_term_scenario" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('goal', 'retirement')),
  "runCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "targetAmountMinor" bigint,
  "targetOn" date,
  "retirementOn" date,
  "retirementSpendingMinor" bigint,
  "retirementIncomeMinor" bigint,
  "planUntilOn" date,
  "monthlyIncomeOverrideMinor" bigint,
  "monthlySpendingOverrideMinor" bigint,
  "returnBps" integer NOT NULL,
  "volatilityBps" integer NOT NULL CHECK ("volatilityBps" >= 0),
  "inflationBps" integer NOT NULL,
  "seed" integer NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "long_term_scenario_userId_idx" ON "long_term_scenario" ("userId");
CREATE INDEX IF NOT EXISTS "long_term_scenario_workspaceId_idx" ON "long_term_scenario" ("workspaceId");
