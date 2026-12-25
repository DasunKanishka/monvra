# Implementation Plan: developer-platform — V1

Source spec: `spec/SPEC-developer-platform.md`

## Overview

Add hashed, scoped, revocable API keys, a versioned `/api/v1` ledger API, HMAC webhooks, OpenAPI docs, and a signed-in Developer-platform surface. The first-party web app keeps using session-cookie `/api/...` routes. Public V1 reads and writes ledger accounts, categories, transactions, and derived balances on the selected workspace according to key scope and membership. Creating a key, revoking a key, registering a webhook, or reading docs writes no journal. Dogfood on local/Docker PostgreSQL. Do not store plaintext keys, accept session cookies on `/api/v1` financial routes, expose later-module public routes, claim Workers webhook reliability, add a paid gateway, or insert sample keys.

## Architecture Decisions

These follow the approved developer-platform spec, the data model, ADR-002, ADR-003, ADR-004, and ADR-005.

- Domain owns key-scope checks, the interaction of those scopes with workspace roles, and webhook URL refusal. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- API keys are hashed with SHA-256, matching the existing invitation-token pattern. The plaintext key and a short prefix are returned once. Later reads show prefix, name, scopes, created time, and revoked state.
- V1 scopes are `ledger:read` and `ledger:write`. `ledger:write` can also read. A read key cannot post or reverse. A key cannot exceed the owning user's workspace rights. A viewer membership cannot write through a key.
- `/api/v1` financial routes authenticate with `Authorization: Bearer`. A missing, unknown, or revoked key returns 401. Session cookies are not accepted on those routes. Key and webhook management still use `requireEnrolledSession`.
- Public V1 selects a workspace with `X-Monvra-Workspace`. A missing header uses the key owner's personal workspace. A non-member returns 403. One member's personal books stay hidden from another member's key.
- Public V1 reuses the existing ledger posting, reversal, listing, and derived-balance path. It does not fork journal rules. Public V1 errors keep `{ error: { code, message } }`.
- Public V1 resources stay ledger-only: accounts with derived balances, categories, transaction list, post, and reverse. Import, budget, planning, investments, business, intelligence, reporting, and household-admin stay on the session API.
- Webhooks store the signing secret so later deliveries can be HMAC-signed. The secret is returned once. V1 events are `transaction.posted` and `transaction.reversed`. Payloads carry event type, transaction id, and workspace id. Failed deliveries are recorded and retried on local Node and Docker. This module does not claim reliable Workers delivery.
- Webhook URLs are untrusted. V1 allows `https`, plus loopback `http` on local and Docker dogfood. Private, link-local, and metadata addresses are refused after host resolution. Redirects onto a refused address are not followed.
- `GET /api/v1/openapi.json` describes the public contract and contains no keys, secrets, or financial records.
- When auth is not configured, key-management, webhook-management, and `/api/v1` financial routes stub 401. OpenAPI may still be read because it contains no secrets or books.
- Routine logs redact API keys, webhook secrets, payees, notes, and balances. Account export includes key and webhook metadata without hashes or secrets. Account deletion removes that user's keys and webhooks.
- The signed-in shell opens Developer-platform. Existing e2e and shell tests that assert `Developer-platform — unavailable` change to the open surface. Hardening stays later. Generative answers stay unavailable.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0.

## Dependency Graph

```
key scopes, role interaction, webhook URL refusal
        │
        ▼
api_key, webhook_endpoint, and webhook_event schema
        │
        ├── create, list, revoke keys
        ├── bearer-key gate on /api/v1
        ├── public ledger reads and writes
        ├── HMAC webhooks, retry, URL refusal
        ├── OpenAPI docs
        └── stubs, redaction, export, deletion
                │
                ▼
        Developer-platform UI, e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain

- [x] Task 1: Enforce API key scopes
- [x] Task 2: Keep key writes inside workspace role
- [x] Task 3: Refuse unsafe webhook URLs

### Checkpoint: Domain

- [x] A read key cannot write; a write key can write
- [x] A viewer membership cannot write through a key
- [x] A private, link-local, or metadata webhook URL is refused
- [x] Domain developer-platform stays free of host imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and public API

- [x] Task 4: Add API key, webhook, and event-log schema
- [x] Task 5: Create, list, and revoke API keys
- [x] Task 6: Authenticate public V1 with bearer keys
- [x] Task 7: Expose public V1 ledger reads
- [x] Task 8: Expose public V1 ledger writes through the existing posting path
- [x] Task 9: Register HMAC webhooks and retry failed deliveries
- [x] Task 10: Serve versioned OpenAPI docs
- [x] Task 11: Fail closed unauthenticated developer-platform routes and redact secrets
- [x] Task 12: Export key metadata and delete keys with the account

### Checkpoint: Public API

- [x] A read key can list personal LKR accounts and cannot post
- [x] A write key can post an LKR expense through the existing ledger path
- [x] A revoked key returns 401
- [x] Unauthenticated key-management requests return 401

### Phase 3: UI

- [x] Task 13: Open Developer-platform with keys, copy-once, and revoke
- [x] Task 14: Show webhooks, secret copy-once, and the docs link

### Checkpoint: Surfaces

- [x] Empty key and webhook lists show an honest empty state
- [x] Create UI copies a secret once and later reads hide it
- [x] The first-party session ledger UI still works without an API key

### Phase 4: Verification and docs

- [x] Task 15: Add developer-platform e2e coverage and open the shell assertions
- [x] Task 16: Update developer-platform docs, security model, privacy draft, and checklist
- [x] Task 17: Review developer-platform against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–12 are met
- [x] No plaintext key storage, session-cookie public financial auth, sample keys, paid gateway, or production-hardening claim was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 and 3 can proceed after Task 1 if they do not share one source file.
- Task 4 depends on Tasks 1 through 3. Task 5 depends on Task 4. Task 6 depends on Task 5. Task 7 depends on Task 6. Task 8 depends on Task 7. Task 9 depends on Task 8 because posted and reversed events come from ledger writes. Task 10 can land after Task 7 if the OpenAPI document only needs the public contract. Task 11 can land with Task 5 if stubs and redaction stay with the first routes. Task 12 depends on Tasks 5 and 9.
- Task 13 depends on Task 5. Task 14 depends on Tasks 9, 10, and 13.
- Do not parallelize route-mount changes in `apps/api/src/app.ts`.
- Do not parallelize migration registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A plaintext API key is stored or logged | High | Persist only the SHA-256 hash; redaction tests cover keys and webhook secrets |
| A session cookie authenticates `/api/v1` and bypasses key revocation | High | Public V1 tests send an enrolled cookie with no bearer key and expect 401 |
| A read key posts because the UI hid a button | High | API tests post with a `ledger:read` key and expect 403 |
| A key reads another member's personal books or writes as a viewer | High | Isolation tests use two enrolled users, a household, and a viewer role |
| Public V1 forks ledger posting and changes balances differently | High | Write tests post the same LKR expense through session and `/api/v1` and compare derived balances |
| A webhook URL reaches a private or metadata address | High | URL tests cover private, link-local, metadata, and refused redirects |
| Webhook retry double-posts a journal | High | Retry tests deliver the same event again and assert balances stay unchanged |
| Existing session ledger tests break after public routes land | Medium | Session `/api/ledger` tests keep running without an API key |
| Existing e2e still expect Developer-platform unavailable | Medium | Task 15 updates those assertions |
| Routine logs include keys, secrets, payees, or balances | Medium | Log redaction tests cover those keys |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: the first-party UI keeps session `/api` routes, public V1 is ledger-only under `/api/v1`, keys are hashed, scoped, and revocable, workspace membership still applies, webhooks are HMAC-signed with refused unsafe URLs, docs are OpenAPI, and hardening stays later. Correct a public-route, scope, or webhook-delivery rule now if it is wrong.
