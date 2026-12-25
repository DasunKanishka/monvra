-- Recurrence detection dismissals. Candidates stay derived.
-- No sample dismissals.

CREATE TABLE IF NOT EXISTS "recurrence_dismissal" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "groupKey" text NOT NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "cadence" text NOT NULL CHECK ("cadence" IN ('weekly', 'monthly', 'yearly')),
  "evidenceIds" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "recurrence_dismissal_userId_idx" ON "recurrence_dismissal" ("userId");
CREATE INDEX IF NOT EXISTS "recurrence_dismissal_workspaceId_idx" ON "recurrence_dismissal" ("workspaceId");
