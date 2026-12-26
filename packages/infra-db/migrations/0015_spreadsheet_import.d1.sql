-- Allow XLS and XLSX import parser values.
-- SQLite cannot alter a CHECK constraint in place, so the table is rebuilt.
-- No sample batches.

PRAGMA foreign_keys = OFF;

CREATE TABLE "import_batch_spreadsheet" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "fileHash" text NOT NULL,
  "parser" text NOT NULL CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940', 'xls', 'xlsx')),
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded')),
  "warnings" text NOT NULL DEFAULT '',
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE
);

INSERT INTO "import_batch_spreadsheet" (
  "id", "userId", "financialAccountId", "fileHash", "parser", "status", "warnings", "createdAt", "workspaceId"
)
SELECT
  "id", "userId", "financialAccountId", "fileHash", "parser", "status", "warnings", "createdAt", "workspaceId"
FROM "import_batch";

DROP TABLE "import_batch";
ALTER TABLE "import_batch_spreadsheet" RENAME TO "import_batch";

CREATE INDEX IF NOT EXISTS "import_batch_userId_idx" ON "import_batch" ("userId");
CREATE INDEX IF NOT EXISTS "import_batch_workspaceId_idx" ON "import_batch" ("workspaceId");

PRAGMA foreign_keys = ON;
