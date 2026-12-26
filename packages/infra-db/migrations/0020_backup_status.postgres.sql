CREATE TABLE "backup_status" (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  "lastAttemptAt" TIMESTAMPTZ NOT NULL,
  "lastOutcome" TEXT NOT NULL CHECK ("lastOutcome" IN ('success', 'failure')),
  "lastSuccessAt" TIMESTAMPTZ
);
