-- Third-party migration preview batches and unsupported-field report items.
-- No sample batches.

CREATE TABLE IF NOT EXISTS "migration_batch" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "source" text NOT NULL CHECK ("source" IN ('actual', 'firefly')),
  "fileHash" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'discarded')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "migration_report_item" (
  "id" text PRIMARY KEY,
  "batchId" text NOT NULL REFERENCES "migration_batch" ("id") ON DELETE CASCADE,
  "sourceKind" text NOT NULL,
  "sourceId" text NOT NULL,
  "reason" text NOT NULL,
  "imported" boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS "migration_batch_userId_idx" ON "migration_batch" ("userId");
CREATE INDEX IF NOT EXISTS "migration_batch_workspaceId_idx" ON "migration_batch" ("workspaceId");
CREATE INDEX IF NOT EXISTS "migration_report_item_batchId_idx" ON "migration_report_item" ("batchId");
