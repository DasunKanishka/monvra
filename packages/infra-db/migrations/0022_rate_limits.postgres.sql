CREATE TABLE "operation_rate_limit" (
  "userId" TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "windowStart" TIMESTAMPTZ NOT NULL,
  "count" INTEGER NOT NULL CHECK ("count" > 0)
);
REVOKE ALL ON TABLE "operation_rate_limit" FROM PUBLIC;
