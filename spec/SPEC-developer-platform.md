# Spec: developer-platform — V1

Status: approved  
Approved: 2026-12-25  
Module: `developer-platform`  
Depends on: `identity`, `ledger`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns API keys, a versioned public REST API, HMAC webhooks, versioned API docs, and the signed-in Developer-platform surface. Identity sessions, ledger posting rules, journal immutability, household membership, and later financial modules stay in their own modules. Creating, listing, or revoking a key, registering a webhook, or reading API docs writes no journal and changes no derived balance.
2. The first-party web app keeps using the existing session-cookie `/api/...` routes. This module adds `/api/v1/...` for key-authenticated clients. It does not move the signed-in UI onto API keys, and it does not rewrite every existing UI route to a version prefix. ADR-002 is satisfied by a versioned public REST API plus versioned docs.
3. Public V1 resources are ledger accounts, categories, transactions, and derived balances, because this module depends on `identity` and `ledger`. Import, budget, planning, investment, business, intelligence, reporting, and household-admin routes stay on the session API in V1. A public V1 write uses the same ledger posting and reversal path as the first-party UI, including integer minor units, original currencies, stored FX snapshots, and immutable posted journals.
4. Public V1 requests authenticate with a bearer API key. A missing, unknown, or revoked key returns 401. Session cookies are not accepted as a substitute on `/api/v1` financial routes. Key management and webhook management still require an enrolled TOTP session. Unauthenticated key, webhook, and Developer-platform session routes stub 401.
5. An API key is hashed at rest, scoped, and revocable. The plaintext key and a short prefix are shown once. Later reads show the prefix, name, scopes, created time, and revoked state, never the plaintext or the hash. V1 scopes are `ledger:read` and `ledger:write`. A read key cannot post or reverse. A write key can read and write. A key cannot exceed the owning user's rights.
6. Household workspaces already exist. Public V1 selects a workspace with the existing `X-Monvra-Workspace` header. A missing header uses the key owner's personal workspace. A workspace the owner does not belong to returns 403. A viewer membership cannot write through a key. A non-member cannot read household books through a key. One member's personal workspace stays hidden from another member's key.
7. A webhook has an endpoint URL, a signing secret, subscribed event types, and an event log with retry state. The signing secret is shown once. The server keeps the secret so later deliveries can be HMAC-signed, and it never returns the secret again. V1 events are `transaction.posted` and `transaction.reversed`. A delivery is HMAC-signed. Failed deliveries are retried with recorded attempts. Payees, notes, and balances stay out of routine logs. Webhook delivery is best-effort on local Node and Docker. This module does not claim reliable delivery on an undeployed Workers Free host.
8. Webhook URLs are untrusted. V1 refuses a URL that is not `https`, except loopback `http` on local and Docker dogfood. It refuses private, link-local, and metadata addresses after resolving the host. Redirects to a refused address are not followed.
9. Versioned docs are an OpenAPI document served at `GET /api/v1/openapi.json`. That document describes the public contract and contains no keys, secrets, or financial records. The signed-in Developer-platform surface lists keys and webhooks, copies a newly created secret once, and links to the versioned docs. Empty key and webhook lists stay empty. This module inserts no sample keys, sample webhooks, or sample transactions.
10. Account export includes key metadata and webhook metadata without plaintext keys, key hashes, or webhook secrets. Password-confirmed account deletion removes that user's keys and webhooks. Routine logs do not contain API keys, webhook secrets, payees, notes, or balances.
11. The signed-in shell can open Developer-platform. Hardening stays later: independent tested backups, production deploy, and pilot-readiness review are not this module. Generative answers stay unavailable. E5 can be marked present for APIs only after the success criteria pass. Self-host plumbing from foundation and identity accounts stay as they are.
12. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, add a paid API gateway, or create a third-party webhook relay. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a revocable, scoped API key that can read or post ledger books on a workspace they belong to, with HMAC webhooks and versioned docs, without weakening session auth or ledger integrity.

The user of this module is the product owner, running Monvra locally first. Circle onboarding stays blocked until legal review. Success means the owner can open Developer-platform, create a `ledger:read` key, copy it once, list personal LKR accounts through `/api/v1` with that key, see a read key refused on a post, create a `ledger:write` key and post an LKR expense, receive a signed `transaction.posted` webhook on a local dogfood endpoint, revoke the key and see later calls fail closed, export key metadata without secrets, and still keep the first-party session UI working. No sample keys appear. Hardening stays later.

## Tech Stack

Accepted from research, identity, ledger, ADR-002, ADR-003, ADR-004, and ADR-005. No new hosted API gateway.

- Domain: host-independent key-scope checks, workspace-role interaction, and webhook URL refusal rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate for key and webhook management, bearer-key gate for `/api/v1` financial routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path. Explicit Monvra migrations add hashed API keys, webhooks, and webhook event logs. No sample rows
- UI: existing React, Vite, Tailwind, and design-system primitives, with an accessible Developer-platform surface
- Docs: OpenAPI 3 JSON generated or stored in-repo. No hosted docs SaaS and no new charting or docs CDN
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No paid API gateway, paid webhook relay, or mandatory custom domain. Application dependencies must remain compatible with `AGPL-3.0-or-later`. HMAC uses the platform crypto API already available to Node and Workers.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, and household commands remain. This module adds no separate package manager.

```
Install:          pnpm install
Dev:              pnpm dev
Dev UI:           pnpm --filter @monvra/web dev
Dev API:          pnpm --filter @monvra/api dev
Build:            pnpm build
Lint:             pnpm lint
Format check:     pnpm format:check
Typecheck:        pnpm typecheck
Unit tests:       pnpm test
E2E tests:        pnpm test:e2e
Docker up:        docker compose up --build
Docker down:      docker compose down
Local health:     curl -sS http://127.0.0.1:8787/health
Public docs:      curl -sS http://127.0.0.1:8787/api/v1/openapi.json
```

Cloud deploy commands stay documented and unrun without authorisation.

## Project Structure

```
packages/domain/src/                 → key scopes, role interaction, webhook URL refusal
packages/infra-db/migrations/        → hashed API keys, webhooks, webhook event logs
apps/api/src/                        → key routes, webhook routes, /api/v1 ledger routes, OpenAPI
apps/web/src/                        → Developer-platform surface: keys, webhooks, docs link
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `api_key`: id, owner user id, name, prefix, key hash, scopes, created at, revoked at
- `webhook_endpoint`: id, owner user id, url, signing secret, event types, created at, disabled at
- `webhook_event`: id, endpoint id, event type, payload, attempt count, last status, next retry at, created at

A public V1 balance is still derived from posted postings in the selected workspace. An API key read writes no journal.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type ApiKeyScope = 'ledger:read' | 'ledger:write';

export function apiKeyCanWrite(scopes: readonly ApiKeyScope[]): boolean {
  // ledger:write is required to post or reverse
}

export function webhookUrlIsAllowed(input: {
  url: string;
  allowLoopbackHttp: boolean;
}): boolean {
  // https, or loopback http on local dogfood; private and metadata hosts stay refused
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Do not persist `Number` floats.
- Creating a key, revoking a key, registering a webhook, or reading docs writes no journal.
- Hash API keys. Show plaintext keys and webhook secrets once.
- Honour key scopes and workspace roles on the server. UI hiding is not access control.
- Public V1 errors keep the existing `{ error: { code, message } }` shape.
- Never log API keys, webhook secrets, payees, notes, or balances.
- Session UI routes stay available after Developer-platform ships.

## Testing Strategy

- Unit: a read key cannot write; a write key can write; a viewer membership cannot write through a key; a refused webhook URL fails closed; domain developer-platform boundary
- API/integration: missing or revoked keys return 401; unauthenticated key-management requests return 401; signed-in without TOTP returns 403; a read key can list personal LKR accounts; a read key cannot post; a write key can post an LKR expense through the existing ledger path; a key cannot read a workspace the owner does not belong to; a webhook delivery is HMAC-signed; a private or metadata webhook URL is refused; account export omits key hashes and webhook secrets
- Component: empty key list, create-key copy-once, revoke, webhook form, docs link, no sample keys
- E2E: enrolled user opens Developer-platform, creates a read key, lists accounts through `/api/v1`, sees a write refused for that key, posts with a write key, and still uses the session ledger UI; keyboard can open Developer-platform; axe or equivalent runs on the Developer-platform screen
- Accessibility: key and webhook forms are keyboard reachable; WCAG 2.2 AA remains the target
- Docker: Compose path can create a key and read `/api/v1` accounts against PostgreSQL
- Fixtures: synthetic books only. No sample keys in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep original currencies; keep posted journals immutable; require an enrolled TOTP session to manage keys and webhooks; require a bearer key on `/api/v1` financial routes; hash keys; honour scopes and workspace membership on the server; refuse unsafe webhook URLs; keep unfinished hardening later; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: deploying; adding a dependency whose licence is unclear; exposing import, budget, planning, investment, business, intelligence, reporting, or household-admin routes on `/api/v1`; sending webhook payloads that include payees or balances beyond the posted event id and workspace id; claiming circle onboarding before legal review
- Never: store API keys in plaintext; accept a session cookie as a `/api/v1` financial credential; let a read key post; let a key exceed the owner's workspace rights; treat UI hiding as access control; follow a webhook redirect onto a refused address; invent an FX rate or missing balance; show fake financial data; mix sample keys into a real workspace; claim reliable cloud webhook delivery before an authorised deploy; claim production hardening in this module

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create a named API key with `ledger:read` or `ledger:write`, copy the plaintext once, list the key by prefix, and revoke it. Later reads never show the plaintext or the hash.
3. `/api/v1` ledger reads and writes require a bearer key. A missing, unknown, or revoked key returns 401. A `ledger:read` key can list accounts, categories, transactions, and derived balances. It cannot post or reverse.
4. A `ledger:write` key can post an LKR expense through the existing ledger path. Posted amounts, currencies, journals, and derived balances stay honest. A public V1 read writes no journal.
5. Public V1 honours `X-Monvra-Workspace` and membership. A missing header uses the key owner's personal workspace. A non-member cannot read household books. A viewer cannot write. One member's personal books stay hidden from another member's key.
6. An enrolled user can register a webhook for `transaction.posted` and `transaction.reversed`, copy the signing secret once, and receive an HMAC-signed delivery on local dogfood. A private, link-local, or metadata URL is refused. Failed deliveries are recorded and retried.
7. `GET /api/v1/openapi.json` returns the versioned public contract and contains no keys, secrets, or financial records. The first-party session `/api` UI continues to work without an API key.
8. Unauthenticated key and webhook management requests fail closed. A password-only or otherwise unverified session cannot create a key. When auth is not configured, those routes stub 401.
9. The signed-in shell can open Developer-platform. Empty key and webhook lists show an honest empty state. No sample keys appear. Existing e2e and shell tests that currently expect Developer-platform unavailable are updated.
10. API key, webhook, and event-log tables run on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
11. Security model, privacy draft, feature checklist, README, and CHANGELOG describe API keys, the versioned ledger API, HMAC webhooks, versioned docs, and remaining later hardening. E5 can be marked present for APIs only after these criteria pass. Independent backups and production deploy stay unclaimed.
12. No mandatory paid service is added. New packages are AGPL-compatible. Routine logs do not contain API keys, webhook secrets, payees, notes, or balances. Account export includes key and webhook metadata without secrets.

## Out of Scope (Deferred)

- Public V1 routes for import, budget, planning, investments, business, intelligence, reporting, and household administration
- OAuth apps, third-party app marketplace, or personal access tokens that skip TOTP enrollment
- Paid API gateway, hosted docs SaaS, or third-party webhook relay
- Production Cloudflare deploy and claimed Workers webhook reliability
- Independent tested backups and pilot-readiness review — `hardening`
- Generative API assistant answers
- Circle onboarding before legal review
- Sample or demo API keys

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: the first-party UI keeps session `/api` routes, public V1 is ledger-only under `/api/v1`, keys are hashed, scoped, and revocable, workspace membership still applies, webhooks are HMAC-signed with refused unsafe URLs, docs are OpenAPI, and hardening stays later.
