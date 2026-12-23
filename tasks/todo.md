# Tasks: foundation — V1

Source spec: `spec/SPEC-foundation.md`  
Plan: `tasks/plan.md`

## Task 1: Create the pnpm workspace and quality scripts

**Description:** Scaffold the TypeScript monorepo with pnpm workspaces, strict TypeScript, lint, format, test, and build scripts. Keep `resources/` gitignored.

**Acceptance criteria:**

- [x] Root workspace files exist and `pnpm install` succeeds
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` run
- [x] `.gitignore` still ignores `resources/`, env files, and build output

**Verification:**

- [x] `pnpm install`
- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] Manual check: `git check-ignore -v resources`

**Dependencies:** None

**Files likely touched:**

- `package.json`
- `pnpm-workspace.yaml`
- `tsconfig.base.json`
- `.gitignore`
- `packages/config/*`

**Estimated scope:** Medium: 3-5 files

## Task 2: Add the host-independent domain package

**Description:** Create `packages/domain` with shared primitives and ports. Enforce that it does not import Cloudflare, D1, R2, Hono, or React.

**Acceptance criteria:**

- [x] Domain package builds as part of the workspace
- [x] A boundary test or lint rule fails on forbidden host imports
- [x] No money values are represented as floats

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: domain sources contain no Cloudflare or Hono imports

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/package.json`
- `packages/domain/src/index.ts`
- `packages/domain/src/ports.ts`
- `packages/domain/src/boundary.test.ts`

**Estimated scope:** Small: 1-2 files plus package config

## Task 3: Add the Hono health API

**Description:** Create `apps/api` with env validation, a JSON error envelope, structured redacted logs, and `GET /health`.

**Acceptance criteria:**

- [x] `GET /health` returns `{ ok: true, service: "monvra-api", persistence: "up" | "down" }`
- [x] Missing required env fails closed
- [x] Logs redact tokens and credentials

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: local health request returns JSON

**Dependencies:** Task 2

**Files likely touched:**

- `apps/api/package.json`
- `apps/api/src/app.ts`
- `apps/api/src/env.ts`
- `apps/api/src/log.ts`
- `.env.example`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: After Tasks 1-3

- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed
- [x] `GET /health` returns JSON
- [x] Domain package has no host imports

## Task 4: Add PostgreSQL adapter, migration plumbing, and Docker Compose

**Description:** Implement the local/Docker persistence path and a migration runner. Do not create the ledger schema.

**Acceptance criteria:**

- [x] Docker Compose starts PostgreSQL and the API
- [x] Health reports persistence up when Postgres is reachable
- [x] Migration plumbing exists for Postgres without ledger tables

**Verification:**

- [x] `docker compose up --build`
- [x] `curl -sS http://127.0.0.1:8787/health`
- [x] Manual check: no ledger tables were created

**Dependencies:** Task 3

**Files likely touched:**

- `docker-compose.yml`
- `packages/infra-db/*`
- `apps/api/src/app.ts`
- `docs/deployment/DOCKER-DEPLOYMENT.md`

**Estimated scope:** Medium: 3-5 files

## Task 5: Add D1 adapter plumbing, files adapter, and Cloudflare config

**Description:** Add D1 and filesystem/R2 adapter skeletons plus Wrangler config for a free hostname. Do not create accounts or deploy.

**Acceptance criteria:**

- [x] D1 adapter implements the persistence port without leaking D1 types into domain
- [x] Local filesystem adapter exists; R2 adapter is config-ready
- [x] Wrangler config targets a free hostname and enables no paid plan

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Wrangler config has no paid flags
- [x] Manual check: no Cloudflare account was created

**Dependencies:** Task 3

**Files likely touched:**

- `packages/infra-db/*`
- `packages/infra-files/*`
- `wrangler.jsonc`
- `apps/api/src/worker.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: After Tasks 4-5

- [x] Docker Compose starts API and PostgreSQL without Cloudflare
- [x] Wrangler config exists and does not enable paid plans
- [x] Review with human before UI work

## Task 6: Build design tokens, themes, and base components

**Description:** Establish the design system: tokens, typography, light/dark themes, and base controls. Read brand files locally from `resources/` if present.

**Acceptance criteria:**

- [x] Tokens cover colour, type, spacing, radius, and elevation
- [x] Light and dark themes both render
- [x] Buttons, inputs, loading, empty, and error states exist

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: theme toggle switches tokens
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 1

**Files likely touched:**

- `apps/web/src/styles/*`
- `apps/web/src/components/ui/*`
- `apps/web/src/theme/*`

**Estimated scope:** Medium: 3-5 files

## Task 7: Build the app shell and honest empty states

**Description:** Create the responsive shell, navigation, and unavailable states. Show API health. Do not render fake financial data or unfinished modules as working features.

**Acceptance criteria:**

- [x] Shell loads on desktop and a mobile viewport
- [x] Keyboard can reach primary navigation and theme control
- [x] No fake balances, transactions, or charts appear

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] `pnpm test:e2e`
- [x] Manual check: unfinished modules are hidden or unavailable

**Dependencies:** Task 3, Task 6

**Files likely touched:**

- `apps/web/src/app/*`
- `apps/web/src/components/shell/*`
- `apps/web/e2e/shell.spec.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Add PWA shell, security headers, and AGPL source offer

**Description:** Make the shell installable, add CSP and security headers, and prominently offer Corresponding Source to network users.

**Acceptance criteria:**

- [x] Manifest and service worker provide an installable shell without claiming offline ledger sync
- [x] Security headers and CSP are present
- [x] A visible source offer satisfies the AGPLv3 section 13 requirement for this app

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: source offer is reachable from the shell
- [x] Manual check: response headers include CSP

**Dependencies:** Task 7

**Files likely touched:**

- `apps/web/public/manifest.webmanifest`
- `apps/web/src/pwa/*`
- `apps/api/src/security-headers.ts`
- `apps/web/src/components/shell/source-offer.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: After Tasks 6-8

- [x] Shell is responsive, keyboard-operable, and free of fake figures
- [x] Light and dark themes work
- [x] Source offer is visible

## Task 9: Add LICENSE and repository docs

**Description:** Add the AGPLv3 licence text and the root project documents required by the spec.

**Acceptance criteria:**

- [x] `LICENSE` is the GNU AGPLv3 text
- [x] Package metadata uses `AGPL-3.0-or-later`
- [x] README, CONTRIBUTING, CHANGELOG, and SECURITY exist and match the current foundation

**Verification:**

- [x] Manual check: `LICENSE` matches AGPLv3
- [x] Manual check: README documents local and Docker commands
- [x] Manual check: no paid service is described as required

**Dependencies:** Task 8

**Files likely touched:**

- `LICENSE`
- `README.md`
- `CONTRIBUTING.md`
- `CHANGELOG.md`
- `SECURITY.md`

**Estimated scope:** Medium: 3-5 files

## Task 10: Add deployment, security, privacy drafts, and feature checklist

**Description:** Write the remaining foundation docs. Mark privacy and terms drafts for legal review.

**Acceptance criteria:**

- [x] Cloud, Docker, and backup docs describe the actual foundation behaviour
- [x] Security model and privacy/compliance drafts exist and are not launch clearance
- [x] Feature checklist tracks every product-brief feature without marking later modules complete

**Verification:**

- [x] Manual check: docs mention free-tier limits and ask-first deploy
- [x] Manual check: privacy draft says legal review is required
- [x] Manual check: aggregation and asset tracking remain excluded

**Dependencies:** Task 4, Task 5, Task 8

**Files likely touched:**

- `docs/deployment/CLOUD-DEPLOYMENT.md`
- `docs/deployment/BACKUP-AND-RECOVERY.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 11: Review foundation against the spec

**Description:** Run the spec success criteria and fix gaps without expanding into later modules.

**Acceptance criteria:**

- [x] Spec success criteria 1–17 pass
- [x] No identity, FX, ledger, or fake dashboard was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] `docker compose up --build` and health check
- [x] Manual check: `git check-ignore -v resources`

**Dependencies:** Task 9, Task 10

**Files likely touched:**

- Foundation files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
