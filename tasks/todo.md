# Tasks: developer-platform — V1

Source spec: `spec/SPEC-developer-platform.md`  
Plan: `tasks/plan.md`

## Task 1: Enforce API key scopes

**Description:** Put host-independent API key scope checks in the domain package. A `ledger:read` key can read. A `ledger:write` key can read and write. A read key cannot post or reverse.

**Acceptance criteria:**

- [x] A `ledger:read` key can read and cannot write
- [x] A `ledger:write` key can read and write
- [x] `packages/domain` still has no host imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: scope helpers write no journal

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/api-key-scope.ts`
- `packages/domain/src/api-key-scope.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 2: Keep key writes inside workspace role

**Description:** Combine key scopes with the existing workspace role checks. A key cannot exceed the owning user's rights. A viewer membership cannot write through a key even if the key has `ledger:write`.

**Acceptance criteria:**

- [x] A write key on a viewer membership cannot write
- [x] A write key on an editor, administrator, or owner membership can write
- [x] A read key cannot write on any membership

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: role-and-scope helpers write no journal

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/api-key-access.ts`
- `packages/domain/src/api-key-access.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Refuse unsafe webhook URLs

**Description:** Refuse a webhook URL that is not `https`, except loopback `http` when local dogfood allows it. Refuse private, link-local, and metadata addresses. Do not follow a redirect onto a refused address.

**Acceptance criteria:**

- [x] An `https` public URL is allowed
- [x] A private, link-local, or metadata URL is refused
- [x] Loopback `http` is allowed only when local dogfood permits it

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: URL helpers write no journal

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/webhook-url.ts`
- `packages/domain/src/webhook-url.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Domain

- [x] A read key cannot write; a write key can write
- [x] A viewer membership cannot write through a key
- [x] A private, link-local, or metadata webhook URL is refused
- [x] Domain developer-platform stays free of host imports
- [x] Review with human before HTTP and UI work

## Task 4: Add API key, webhook, and event-log schema

**Description:** Add PostgreSQL and D1 migrations for hashed API keys, webhook endpoints, and webhook event logs. Insert no sample keys or webhooks.

**Acceptance criteria:**

- [x] API key, webhook, and event-log tables exist on PostgreSQL, and matching D1 SQL exists
- [x] Keys store a hash and prefix, not the plaintext
- [x] Migrations insert no sample key or webhook

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: migrations insert no sample keys

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**

- `packages/infra-db/migrations/0014_developer_platform.postgres.sql`
- `packages/infra-db/migrations/0014_developer_platform.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Create, list, and revoke API keys

**Description:** Let an enrolled user create a named key with `ledger:read` or `ledger:write`, copy the plaintext once, list keys by prefix, and revoke a key. Later reads never show the plaintext or the hash. Creating or revoking a key writes no journal.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a signed-in session without TOTP returns 403
- [x] Create returns the plaintext once; later lists show the prefix and never the hash
- [x] A revoked key stays listed as revoked

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: key create writes no journal

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/developer-platform.ts`
- `apps/api/src/app.developer-platform.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Authenticate public V1 with bearer keys

**Description:** Require `Authorization: Bearer` on `/api/v1` financial routes. A missing, unknown, or revoked key returns 401. An enrolled session cookie without a bearer key returns 401.

**Acceptance criteria:**

- [x] A missing, unknown, or revoked key returns 401
- [x] An enrolled session cookie without a bearer key returns 401 on `/api/v1` financial routes
- [x] A valid key identifies the owning enrolled user

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: key authentication writes no journal

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/api-key-auth.ts`
- `apps/api/src/app.developer-platform.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 7: Expose public V1 ledger reads

**Description:** Let a valid key list accounts with derived balances, categories, and transactions on the selected workspace. A missing workspace header uses the key owner's personal workspace. A non-member cannot read household books. A public V1 read writes no journal.

**Acceptance criteria:**

- [x] A `ledger:read` key can list personal LKR accounts, categories, and transactions
- [x] A key cannot read a workspace the owner does not belong to, and one member cannot read another member's personal books
- [x] A public V1 read writes no journal and changes no derived balance

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: existing session ledger reads still work without an API key

**Dependencies:** Task 6

**Files likely touched:**

- `apps/api/src/public-ledger.ts`
- `apps/api/src/app.developer-platform.test.ts`
- `apps/api/src/ledger.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Expose public V1 ledger writes through the existing posting path

**Description:** Let a `ledger:write` key post and reverse through the existing ledger path. A `ledger:read` key cannot post or reverse. A viewer membership cannot write. Posted amounts, currencies, journals, and derived balances stay honest.

**Acceptance criteria:**

- [x] A `ledger:write` key can post an LKR expense, and a `ledger:read` key write returns 403
- [x] A viewer membership cannot post through a write key
- [x] Public V1 posting uses the existing ledger path and leaves derived balances honest

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: session posting still works without an API key

**Dependencies:** Task 7

**Files likely touched:**

- `apps/api/src/public-ledger.ts`
- `apps/api/src/app.developer-platform.test.ts`
- `apps/api/src/ledger.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Register HMAC webhooks and retry failed deliveries

**Description:** Let an enrolled user register a webhook for `transaction.posted` and `transaction.reversed`, copy the signing secret once, and disable a webhook. Deliver HMAC-signed events after public or session ledger writes. Record failed attempts and retry. Refuse unsafe URLs. Do not claim reliable Workers delivery.

**Acceptance criteria:**

- [x] Registering a webhook returns the signing secret once; later reads hide it
- [x] A local dogfood delivery is HMAC-signed, and a private or metadata URL is refused
- [x] A failed delivery is recorded and retried without writing a second journal

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: webhook registration writes no journal

**Dependencies:** Task 8

**Files likely touched:**

- `apps/api/src/developer-platform.ts`
- `apps/api/src/webhooks.ts`
- `apps/api/src/app.developer-platform.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Serve versioned OpenAPI docs

**Description:** Serve `GET /api/v1/openapi.json` describing the public ledger contract. The document contains no keys, secrets, or financial records.

**Acceptance criteria:**

- [x] `GET /api/v1/openapi.json` returns the versioned public contract
- [x] The document contains no keys, secrets, or financial records
- [x] Session `/api` routes stay undocumented as public key routes unless they are also on `/api/v1`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: `curl -sS http://127.0.0.1:8787/api/v1/openapi.json` contains no secrets

**Dependencies:** Task 7

**Files likely touched:**

- `apps/api/src/openapi.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.developer-platform.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 11: Fail closed unauthenticated developer-platform routes and redact secrets

**Description:** When auth is not configured, key-management, webhook-management, and `/api/v1` financial routes stub 401. Routine logs redact API keys and webhook secrets as well as the existing sensitive fields.

**Acceptance criteria:**

- [x] Unauthenticated key, webhook, and `/api/v1` financial requests return 401 rather than 404
- [x] Log redaction covers API keys and webhook secrets
- [x] Routine logs do not contain keys, secrets, payees, notes, or balances

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: developer-platform stubs match the household fail-closed pattern

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 12: Export key metadata and delete keys with the account

**Description:** Include key and webhook metadata in account export without plaintext keys, key hashes, or webhook secrets. Password-confirmed account deletion removes that user's keys and webhooks.

**Acceptance criteria:**

- [x] Account export includes key and webhook metadata without hashes or secrets
- [x] Account deletion removes that user's keys, webhooks, and event logs
- [x] Export copy mentions developer-platform records

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: export does not include another user's keys

**Dependencies:** Task 5, Task 9

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/developer-platform.ts`
- `apps/api/src/app.developer-platform.test.ts`
- `apps/web/src/components/auth/account-data.tsx`
- `apps/web/src/components/auth/account-data.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Public API

- [x] A read key can list personal LKR accounts and cannot post
- [x] A write key can post an LKR expense through the existing ledger path
- [x] A revoked key returns 401
- [x] Unauthenticated key-management requests return 401

## Task 13: Open Developer-platform with keys, copy-once, and revoke

**Description:** Open Developer-platform in the signed-in shell. Let the user create a key, copy the plaintext once, list prefixes, and revoke a key. Empty key lists show an honest empty state. The first-party session ledger UI still works without an API key.

**Acceptance criteria:**

- [x] The signed-in shell can open Developer-platform
- [x] Create UI copies the plaintext once and later reads hide it
- [x] Empty key lists show an honest empty state

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: no sample keys appear

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/app/shell.test.tsx`
- `apps/web/src/components/developer-platform/developer-platform-panel.tsx`
- `apps/web/src/components/developer-platform/developer-platform-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 14: Show webhooks, secret copy-once, and the docs link

**Description:** Let the user register and disable a webhook, copy the signing secret once, and open the versioned docs. Do not claim reliable cloud delivery.

**Acceptance criteria:**

- [x] Webhook UI copies the signing secret once and does not show it later
- [x] The docs link opens the versioned OpenAPI contract
- [x] Empty webhook lists show an honest empty state

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can open Developer-platform

**Dependencies:** Task 9, Task 10, Task 13

**Files likely touched:**

- `apps/web/src/components/developer-platform/developer-platform-panel.tsx`
- `apps/web/src/components/developer-platform/developer-platform-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Surfaces

- [x] Empty key and webhook lists show an honest empty state
- [x] Create UI copies a secret once and later reads hide it
- [x] The first-party session ledger UI still works without an API key

## Task 15: Add developer-platform e2e coverage and open the shell assertions

**Description:** Cover the enrolled developer-platform path in Playwright: create a read key, list accounts through `/api/v1`, see a write refused, post with a write key, and keep the session ledger UI working. Update existing e2e and shell assertions that currently expect Developer-platform unavailable.

**Acceptance criteria:**

- [x] An enrolled user can create a key, list `/api/v1` accounts, and post with a write key
- [x] A read key write is refused; session ledger UI still works; keyboard can open Developer-platform
- [x] axe or equivalent runs on the Developer-platform screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Developer-platform

**Dependencies:** Task 8, Task 13, Task 14

**Files likely touched:**

- `apps/web/e2e/developer-platform.spec.ts`
- `apps/web/src/app/shell.test.tsx`
- Existing e2e specs that assert `Developer-platform — unavailable`

**Estimated scope:** Medium: assertion updates plus developer-platform e2e

## Task 16: Update developer-platform docs, security model, privacy draft, and checklist

**Description:** Document API keys, the versioned ledger API, HMAC webhooks, versioned docs, and remaining later hardening. Mark E5 present for APIs only after the criteria pass. Independent backups and production deploy stay unclaimed.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe API keys, `/api/v1`, HMAC webhooks, versioned docs, and remaining later hardening
- [x] Feature checklist records E5 APIs as present only after the criteria pass
- [x] Docs do not claim plaintext key storage, reliable Workers webhook delivery, production deploy, or sample keys

**Verification:**

- [x] Manual check: docs do not claim production deploy or sample keys
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 11, Task 15

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 17: Review developer-platform against the spec

**Description:** Run the developer-platform success criteria and fix gaps without expanding into later-module public routes, OAuth apps, a paid gateway, sample keys, or production hardening.

**Acceptance criteria:**

- [x] Spec success criteria 1–12 pass
- [x] No plaintext key storage, session-cookie public financial auth, sample keys, paid gateway, or production-hardening claim was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose developer-platform path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 16

**Files likely touched:**

- Developer-platform files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
