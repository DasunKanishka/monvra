# Architecture Decisions

Status: accepted for V1 research  
Module: `research`  
Spec: `spec/SPEC-research.md`  
Date: 2026-12-22

These decisions follow `docs/research/FREE-INFRASTRUCTURE.md`, `docs/research/SRI-LANKA-FINANCIAL-ECOSYSTEM.md`, `docs/research/FEATURE-FEASIBILITY.md`, and `docs/architecture/DATA-MODEL.md`. Free-tier terms can change. None of these choices is a claim of permanent free operation or production-grade reliability.

## ADR-001: Modular TypeScript monorepo

### Status

Accepted

### Context

The financial domain must stay independent of hosting, UI, and Cloudflare APIs. The product needs a web app, API, ledger, import engine, and later household/API modules.

### Decision

Use a TypeScript monorepo with explicit packages for frontend, backend, financial domain, accounting, budgeting, import/export, reporting, AI adapters, infrastructure adapters, and shared validation.

### Alternatives considered

- Single Next.js app with domain logic in route handlers. Rejected: couples ledger rules to one host and UI framework.
- Separate repositories per module. Rejected: too much coordination for a pilot with one product owner.

### Consequences

Domain packages can be tested without Cloudflare. Infrastructure adapters implement persistence, files, email, and jobs.

## ADR-002: React + Vite frontend, Hono API

### Status

Accepted

### Context

The brief prefers React, TypeScript, Vite, Tailwind CSS v4, and shadcn/ui, and a Cloudflare-compatible server framework.

### Decision

- Frontend: React, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, PWA.
- API: Hono on the chosen host, REST, Zod validation.
- Next.js is not the V1 application framework.

### Alternatives considered

- Next.js as the full-stack default. Rejected for V1: the preferred host is Cloudflare Workers/static assets, and a Vite SPA plus Hono keeps the financial API portable to Docker/Node.
- Remix or a native mobile app. Rejected: not required for the pilot; PWA covers mobile web.

### Consequences

UI talks to a versioned REST API. Charting library remains to be licence-checked at implementation time.

## ADR-003: Cloudflare Workers, static assets, D1, and R2 for the zero-cost cloud pilot

### Status

Superseded by ADR-009

### Context

Pilot recurring cost target is USD 0 / LKR 0. Cloudflare Free quotas were verified on 2026-12-22. Vercel Hobby is personal or non-commercial only. Netlify Free can pause at 300 credits. Custom domain is optional for hosting.

### Decision

Cloud pilot hosting:

- Workers for the API
- Workers static assets or Pages for the frontend
- D1 for the cloud database
- R2 for temporary imports and reports
- Turnstile for bot protection
- Cron Triggers for light scheduled jobs
- Free `*.workers.dev` or `*.pages.dev` hostname

Do not enable paid plans or pay-as-you-go.

### Alternatives considered

- Vercel Hobby. Rejected: Terms of Service restrict Hobby to personal or non-commercial use.
- Netlify Free. Rejected as primary: credit exhaustion pauses the site; 300 credits are a tight fit for an authenticated finance app.
- Neon Free as primary cloud DB. Rejected as primary: 6-hour restore history, compute suspend, and commercial-use terms not re-verified. Kept as a Postgres alternative.
- Supabase Free. Rejected: pauses after one week of inactivity; Free has no automatic backups.

### Consequences

- D1 Free: 500 MB per database, 7-day Time Travel, 10 ms Worker CPU, 100,000 requests/day.
- Atomic ledger posts use D1 `batch()`, not `BEGIN`/`COMMIT`.
- Heavy work such as Monte Carlo runs in the browser.
- Independent exports are mandatory because Time Travel is not a backup.
- This is quota-bound zero-cost operation, not bank-grade durability.

## ADR-004: Database adapters; D1 in cloud, Postgres in Docker

### Status

Superseded by ADR-009

### Context

Self-hosting and local development are required. D1 is SQLite-compatible and Cloudflare-specific. The domain must not import Cloudflare bindings.

### Decision

Define a persistence port in the domain/infrastructure boundary.

- Cloud adapter: D1
- Docker/local adapter: PostgreSQL
- Tests may use SQLite where behaviour is equivalent, with ledger atomicity tests on the real adapter semantics

Drizzle ORM is the preferred query layer, subject to implementation-time confirmation of D1 and Postgres support.

### Alternatives considered

- D1 only, including local. Rejected: Docker self-hosting should not require Cloudflare.
- Postgres everywhere, including cloud via Neon. Rejected as primary because D1 fits the Cloudflare zero-cost pilot more directly. Neon remains the documented escape hatch if D1 limits fail the pilot.

### Consequences

SQL dialect differences stay in adapters. Migrations exist for both D1 and Postgres.

## ADR-005: Better Auth, with recovery limited until email exists

### Status

Accepted, with CONDITIONAL email. The recovery clauses below are superseded in part by ADR-011.

### Context

Auth must be open-source, support sessions, TOTP, and recovery, and run on Cloudflare. Clerk is not a zero-cost default. Resend Free cannot mail other users without a verified custom domain.

### Decision

Use Better Auth with HTTP-only secure cookies, TOTP, session revocation, and rate limiting. Passkeys remain implementation-time verification.
Until a sending domain is authorised:

- do not pretend reset mail was delivered to other users
- keep TOTP backup codes and authenticated recovery paths
- treat household invitation email as CONDITIONAL

Ask first before buying a domain or creating a Resend account.

### Alternatives considered

- Clerk. Rejected: hosted dependency, not verified as permanently free for commercial use.
- Password-only auth with no recovery. Rejected: the brief forbids sacrificing secure recovery.

### Consequences

Identity can ship. Full email recovery and invite mail wait on an authorised domain or an equivalent free sending path.

## ADR-006: Manual-first FX, prices, and AI

### Status

Accepted. The FX and AI clauses below are superseded in part by ADR-011. The investment-price clause stands.

### Context

CBSL redistribution rights are uncertain. CSE data is licensed. No free generative AI provider was verified. Paid APIs are forbidden as recurring infrastructure.

### Decision

- FX: manual rates and user overrides; provider interface for later sources; store source and effective date.
- Investments: manual or CSV prices; no fabricated live CSE prices.
- AI: deterministic insights and rules by default; optional user-supplied provider key; no financial records sent to an external model without explicit consent.

### Alternatives considered

- Scrape CBSL or CSE. Rejected: licence and terms not verified; scraping is not an acceptable data strategy.
- Paid OpenAI or similar as a required service. Rejected: violates the zero-cost constraint.

### Consequences

The product remains usable offline from third-party market data. Later providers plug in without changing the ledger.

## ADR-007: File import is the V1 connectivity path

### Status

Accepted

### Context

No verified free third-party Sri Lankan bank aggregation API. Retail banks often document PDF statements; some business channels document CSV, OFX, or MT940.

### Decision

V1 connectivity is file import and manual entry. CSV uses column mapping. OFX, QFX, QIF, CAMT.053, and documented MT940 are supported parsers. PDF import stays CONDITIONAL. Bank aggregation remains FUTURE behind a provider interface.

Never store online-banking passwords. Never scrape internet banking.

### Alternatives considered

- Launch with Plaid or similar. Rejected: Sri Lanka coverage, pricing, and commercial terms unverified; also excluded from V1 scope.
- Hardcode one CSV schema for all banks. Rejected: ecosystem research found no shared schema.

### Consequences

Import quality depends on user mapping and synthetic statement tests, not live bank credentials.

## ADR-008: No mandatory paid domain, email, AI, or market data

### Status

Accepted

### Context

The brief forbids mandatory paid integrations and says a custom domain must not be a hosting prerequisite.

### Decision

The app must run on a free provider subdomain. Paid domain, paid email, paid AI, and paid market data are not required to use the ledger, budgets, imports, or reports.
Outbound mail to other users remains an operational limitation until a domain is authorised.

### Alternatives considered

- Require a custom domain at launch. Rejected: contradicts the free-domain requirement.
- Skip account recovery entirely. Rejected: insecure.

### Consequences

Pilot onboarding of the circle may be limited until email can be sent. That limitation is documented rather than hidden.

## ADR-009: PostgreSQL for portable containers and Cloudflare Workers

### Status

Accepted on 2026-12-26 with `spec/SPEC-hardening.md`. Supersedes ADR-003 and ADR-004.

### Context

The owner needs to recover the complete installation after losing a host and move between hosting providers. The pilot must remain within free allowances.

### Decision

- Prepare both a portable Docker container and Cloudflare Workers for cloud deployment.
- Use PostgreSQL 16 or later on both runtimes. Neon Free is the default hosted database for Cloudflare.
- Store production pending import and migration files in PostgreSQL.
- Use the same encrypted full-database backup to move between runtimes.
- Recommend the Docker container for the pilot because it supports every existing feature and does not have the Workers Free CPU limit.
- Retain the earlier D1 migrations and D1 and R2 adapters without extending them.

### Alternatives considered

- Keep D1 and R2 for Cloudflare. Rejected because different database and file stores complicate complete backup and movement between hosts.
- Weaken password hashing to fit Workers Free. Rejected because authentication security takes precedence.

### Consequences

Both runtimes share transactional migrations and ledger behaviour. Cloudflare remains subject to hosted CPU, memory, and subrequest verification, and Actual Budget migration is unsupported there. Preparing these deployments does not authorise deploying either one. Production remains owner-only, and circle onboarding remains blocked until legal review.

## ADR-010: Keep AGPL-3.0-or-later and require a contributor licence agreement

### Status

Accepted on 2026-12-28 by the product owner. The agreement text and the name-and-logo note are drafts awaiting legal review.

### Context

Monvra is licensed under `AGPL-3.0-or-later` (`spec/SPEC-foundation.md`). `docs/intent/monvra.md` plans a commercial product after the pilot. `CONTRIBUTING.md` accepted contributions under the AGPL only. Under those terms, the first merged outside contribution would end the owner's ability to offer Monvra under other terms or to change its licence without that contributor's consent. On the decision date every commit was the owner's, so nothing had been lost.

### Decision

- Keep `AGPL-3.0-or-later` as the public licence.
- Require a contributor licence agreement before merging work from anyone other than the owner. It is a licence grant with the right to relicense, not a copyright assignment. Draft: `docs/legal/CONTRIBUTOR-LICENSE-AGREEMENT.md`.
- Merge no outside contribution until the agreement has passed legal review.
- State the copyright holder in `NOTICE`, and keep the Monvra name and logo outside the licence under AGPL section 7(e) (`TRADEMARKS.md`).

### Alternatives considered

- Accept contributions under the AGPL only, with or without a sign-off line. Rejected because it blocks commercial licensing once outside work is merged.
- Require copyright assignment. Rejected because a licence grant gives the owner the same practical freedom and contributors accept it more readily.
- Move to a permissive licence such as MIT. Rejected because anyone could build a closed competing service from the code.
- Move to a source-available licence now. Rejected because Monvra would stop being open source. The agreement keeps this possible later.

### Consequences

Some contributors will decline to sign. The owner can offer commercial licences or change the licence for future releases; releases already published under the AGPL stay under it. Anyone may self-host Monvra or run a competing hosted copy if they publish their changes.

## ADR-011: V2 exchange rates, assistant models, and recovery without mail

### Status

Accepted on 2026-12-29 with the V2 capability map.

### Context

ADR-006 kept exchange rates manual and kept generative answers out, because no free rate source and no free model had been verified. ADR-005 limited recovery until a sending domain exists. The approved V2 map replaces those product decisions. Frankfurter was checked on 2026-12-28: no API key, LKR coverage, commercial use and storage allowed, and a live USD/LKR quote returned. Cloudflare Workers AI was checked the same day: a free daily allocation that stops rather than bills, and docs that say customer content is not used to train models. Outbound mail to other people is still unavailable without an owned domain.

### Decision

- Exchange rates are fetched daily from Frankfurter. A user override wins. Every converted amount still stores source and effective date. Manual entry remains available when the feed fails.
- The assistant may use a built-in model on the Cloudflare Workers AI free allocation, only after the user consents. Users may also add their own key for Anthropic, OpenAI, Google, or an OpenAI-compatible provider. Monvra calculates every figure; the model interprets the question and words the answer. When the free allocation is exhausted, answers fall back to the built-in non-generative replies.
- Until mail exists, the admin can issue a one-time password or two-factor reset link and pass it on personally. The product still does not claim that mail was sent.
- Investment prices stay manual or CSV. Live CSE prices stay out.

Creating the Cloudflare account and API token for the built-in model remains the owner's action.

### Alternatives considered

- Keep rates manual only. Rejected because a free, licensed daily source with LKR coverage is now verified.
- Scrape Google for rates. Rejected because Google publishes no exchange-rate API and scraping breaks its terms.
- Require each user to bring a model key. Rejected because the owner asked for a Monvra-supplied model as well.
- Wait for email before any recovery path besides backup codes. Rejected because the admin can pass a one-time link without mail.

### Consequences

ADR-006 no longer describes V2 FX or AI behaviour. ADR-005 still forbids pretending that mail was delivered. `fx-auto-rates`, `assistant-models`, and `admin-access` carry the implementation detail. Pilot cost stays USD 0 while the Workers AI free allocation holds; exceeding it fails closed rather than billing.

## Uncertain items

- The contributor licence agreement and the name-and-logo note have not had legal review.
- Much of the code was written with AI assistance under the owner's direction. How far copyright protects such code is unsettled in several countries, and the AGPL is enforced through copyright.

- Neon and Supabase commercial-use terms were not re-verified.
- Better Auth passkey and TOTP details need implementation-time confirmation.
- Charting, PDF, and XLSX libraries need licence and maintenance checks before adoption.
- Cloudflare's Workers AI no-training statement was read in the product docs on 2026-12-28. A secondary report the same month said the contractual wording had moved; that report was not confirmed against the contract.
- The 2026 amendment to Sri Lankan capital-gains rules was not read in the amending Act itself. The tax-loss view still claims no Sri Lankan tax saving.
- GitHub Actions free minutes were not re-verified.
- IRD rates for year of assessment 2026/2027 were not verified.
- PDPA Parts II, IV, and VII commencement dates remain uncertain.
