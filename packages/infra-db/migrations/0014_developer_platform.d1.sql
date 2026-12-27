-- Hashed API keys, webhook endpoints, and webhook event logs for D1/SQLite.

-- No sample keys or webhooks.

CREATE TABLE IF NOT EXISTS "api_key" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "prefix" text NOT NULL,
  "keyHash" text NOT NULL UNIQUE,
  "scope" text NOT NULL CHECK ("scope" IN ('ledger:read', 'ledger:write')),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" text
);

CREATE INDEX IF NOT EXISTS "api_key_ownerUserId_idx" ON "api_key" ("ownerUserId");

CREATE TABLE IF NOT EXISTS "webhook_endpoint" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "signingSecret" text NOT NULL,
  "eventTypes" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "disabledAt" text
);

CREATE INDEX IF NOT EXISTS "webhook_endpoint_ownerUserId_idx" ON "webhook_endpoint" ("ownerUserId");

CREATE TABLE IF NOT EXISTS "webhook_event" (
  "id" text PRIMARY KEY,
  "endpointId" text NOT NULL REFERENCES "webhook_endpoint" ("id") ON DELETE CASCADE,
  "eventType" text NOT NULL CHECK ("eventType" IN ('transaction.posted', 'transaction.reversed')),
  "payload" text NOT NULL,
  "attemptCount" integer NOT NULL DEFAULT 0 CHECK ("attemptCount" >= 0),
  "lastStatus" integer,
  "nextRetryAt" text,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "webhook_event_endpointId_idx" ON "webhook_event" ("endpointId");
