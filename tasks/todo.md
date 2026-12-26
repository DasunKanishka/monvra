# Tasks: hardening — V1

Status: approved  
Approved: 2026-12-26  
Source spec: `spec/SPEC-hardening.md`  
Plan: `tasks/plan.md`

Write a failing test before each behaviour change. Use synthetic books only. Work on `develop`; do not deploy or push without approval.

## Task 1: Check Cloudflare compatibility and measure the heaviest operations

**Description:** Determine early whether Cloudflare Workers can run Monvra, before building the cloud runtime.

**Acceptance criteria:**

- [x] Wrangler is pinned as a development dependency only after licence, transitive dependency, install-script, and audit checks pass
- [x] A local Worker build and runtime check cover registration, password sign-in, TOTP, ledger posting, CSV and XLSX import, Actual Budget migration, PDF and XLSX reports, and account export
- [x] `docs/research/CLOUDFLARE-FEASIBILITY.md` records bundle size, compatibility, CPU time, memory, and database query counts, and marks each operation supported, unsupported, or awaiting hosted verification
- [x] Password hashing remains unchanged, and nothing is deployed

**Verification:**

- [x] Run the local Worker build and feasibility checks against an isolated PostgreSQL database with synthetic data
- [x] `pnpm --filter @monvra/api typecheck`

**Dependencies:** None

**Files likely touched:**

- `docs/research/CLOUDFLARE-FEASIBILITY.md`
- `apps/api/package.json`
- `pnpm-lock.yaml`
- `wrangler.jsonc`

**Estimated scope:** Medium: 3–5 files

## Task 2: Audit dependencies, resolve licence findings, and check for committed secrets

**Description:** Review the full dependency tree and repository history for security and licensing issues.

**Acceptance criteria:**

- [x] Production and full dependency audits are recorded, including the previous `unzipper` and `uuid` findings
- [x] Compatible pinned updates or overrides fix reachable critical and high findings; deferred findings include reachability, mitigation, reason, and review date
- [x] The undeclared licence of `buffers` is resolved or documented
- [x] Tracked files and Git history are checked for committed secrets without printing secret values

**Verification:**

- [x] `pnpm audit --prod` and `pnpm audit`
- [x] `pnpm exec vitest run apps/api/src/app.import.test.ts apps/api/src/report-xlsx.test.ts apps/api/src/report-pdf.test.ts`
- [x] `pnpm build`

**Dependencies:** Task 1

**Files likely touched:**

- `docs/security/DEPENDENCY-AUDIT.md`
- `pnpm-workspace.yaml`
- `apps/api/package.json`
- `pnpm-lock.yaml`

**Estimated scope:** Medium: 3–5 files

## Checkpoint: Feasibility

- [x] Cloudflare results identify supported, unsupported, and unverified operations
- [x] Dependency and secret findings are recorded
- [x] Existing tests and build pass

## Task 3: Validate production configuration and configure authentication origins and passkeys

**Description:** Require safe production settings and make authentication work on the configured public HTTPS origin.

**Acceptance criteria:**

- [x] Production requires a database URL, authentication secret, HTTPS public URL, and owner email; errors name invalid settings without revealing values
- [x] Known placeholder secrets and default development database passwords are rejected
- [x] Remote PostgreSQL connections verify TLS; private Compose database connections are supported
- [x] Trusted origins and passkeys use the configured production origin and exclude development origins in production
- [x] `.env.example` contains keys only, and development configuration continues to work

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/env.test.ts apps/api/src/app.auth.test.ts`
- [x] Start the API locally with invalid production settings and confirm it stops

**Dependencies:** Task 1

**Files likely touched:**

- `apps/api/src/env.ts`
- `apps/api/src/env.test.ts`
- `apps/api/src/auth.ts`
- `apps/api/src/node.ts`
- `.env.example`

**Estimated scope:** Medium: 3–5 files

## Task 4: Restrict production registration and household invitations to the owner-only pilot

**Description:** Enforce the private pilot on the server until legal review.

**Acceptance criteria:**

- [x] Every account-creation path allows only the configured owner email, and concurrent registration attempts create at most one production user
- [x] Production refuses household invitation creation, acceptance, and any other addition of a different member
- [x] A restored owner account can still sign in
- [x] The UI explains that registration and invitations are unavailable
- [x] Development and existing household tests retain their current behaviour

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/app.auth.test.ts apps/api/src/app.household.test.ts apps/api/src/app.production-access.test.ts`
- [x] Check registration and Household screens in the browser

**Dependencies:** Task 3

**Files likely touched:**

- `apps/api/src/auth.ts`
- `apps/api/src/household.ts`
- `apps/api/src/app.production-access.test.ts`
- `apps/web/src/components/auth/register-form.tsx`
- `apps/web/src/components/household/household-panel.tsx`

**Estimated scope:** Medium: 3–5 files

## Checkpoint: Production access

- [x] Unsafe production configuration fails closed
- [x] Only the configured owner can register in production
- [x] Existing development sign-in and household tests pass

## Task 5: Make PostgreSQL migrations transactional and hold migration locks on one connection

**Description:** Ensure database upgrades either complete each migration or roll it back, including when several processes start together.

**Acceptance criteria:**

- [x] Migration locking, execution, and unlocking use one dedicated database connection
- [x] Each migration and its migration record commit or roll back together
- [x] Concurrent migration attempts do not apply the same migration twice
- [x] Development startup still migrates automatically; a separate check reports pending migrations for production

**Verification:**

- [x] `pnpm exec vitest run packages/infra-db/src/migrate.test.ts packages/infra-db/src/postgres.test.ts`
- [x] Upgrade an isolated database from the previous schema and compare existing synthetic data

**Dependencies:** Task 3

**Files likely touched:**

- `packages/infra-db/src/postgres.ts`
- `packages/infra-db/src/postgres.test.ts`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`
- `apps/api/src/node.ts`

**Estimated scope:** Medium: 3–5 files

## Task 6: Create and verify encrypted database backups

**Description:** Add an operator command that creates a consistent, encrypted full-database backup.

**Acceptance criteria:**

- [x] `node apps/api/dist/operations.js backup` creates a PostgreSQL custom-format dump encrypted with AES-256-GCM and a unique nonce
- [x] Encryption uses a separate `MONVRA_BACKUP_KEY`; neither that key nor `BETTER_AUTH_SECRET` is stored in the backup
- [x] No plaintext dump is written to disk, and secrets are not passed as command-line arguments
- [x] The stored backup is verified before success is recorded; incomplete files are removed after failure
- [x] A backup that would exceed the default 5 GiB or configured storage cap fails and preserves existing backups

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/backup.test.ts`
- [x] Create a backup of an isolated synthetic database and confirm the file is encrypted

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/backup.ts`
- `apps/api/src/backup.test.ts`
- `apps/api/src/operations.ts`
- `apps/api/src/env.ts`
- `.env.example`

**Estimated scope:** Medium: 3–5 files

## Task 7: Restore encrypted backups into a separate empty database

**Description:** Add a restore command that verifies the backup and recovers a complete installation without changing the live database.

**Acceptance criteria:**

- [x] Restore reads the target from `MONVRA_RESTORE_DATABASE_URL` and refuses the live database or any non-empty target
- [x] Wrong keys, truncated files, tampering, and incompatible formats fail before data is written
- [x] Restored sessions and pending authentication challenges are removed
- [x] Restore verifies table counts, foreign keys, balanced journals per currency, and derived account balances
- [x] Restricted temporary files are removed after success or failure

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/backup.test.ts apps/api/src/restore.test.ts`
- [x] Restore synthetic data across all modules and sign in with the original password and TOTP

**Dependencies:** Task 6

**Files likely touched:**

- `apps/api/src/restore.ts`
- `apps/api/src/restore.test.ts`
- `apps/api/src/operations.ts`

**Estimated scope:** Medium: 3–5 files

## Task 8: Add optional S3-compatible backup storage

**Description:** Allow cloud installations to keep encrypted backups independently of the application host.

**Acceptance criteria:**

- [x] The same encrypted backup format can be written to, listed from, read from, and deleted from a private S3-compatible bucket
- [x] Requests use AWS Signature Version 4 over HTTPS and credentials come only from environment variables
- [x] Local filesystem storage remains the default; incomplete remote-storage configuration fails closed
- [x] Storage and upload failures preserve existing backups and do not expose credentials

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/backup-storage.test.ts`
- [x] Run backup and restore against a local S3-compatible test server

**Dependencies:** Task 7

**Files likely touched:**

- `apps/api/src/backup-storage.ts`
- `apps/api/src/backup-storage.test.ts`
- `apps/api/src/backup.ts`
- `apps/api/src/operations.ts`
- `.env.example`

**Estimated scope:** Medium: 3–5 files

## Task 9: Add daily scheduling, retention, and backup-before-upgrade

**Description:** Automate backups and require a verified backup before changing an existing production database.

**Acceptance criteria:**

- [x] Daily scheduling creates a backup when one is due, including after a restart
- [x] Retention keeps 7 daily, 4 weekly, and 3 pre-upgrade backups, deletes only recognised Monvra backups, and runs only after a new backup is verified
- [x] Backups and upgrades share a dedicated advisory lock to prevent overlap
- [x] Upgrade backs up an existing database before pending migrations and stops if the backup fails; an empty database initialises without a backup
- [x] Production startup refuses application traffic when migrations are pending
- [x] A GitHub Actions backup workflow is disabled by default, and cron and macOS scheduling are documented

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/backup.test.ts apps/api/src/operations.test.ts`
- [x] Run upgrade against isolated empty and existing databases, including a simulated backup failure

**Dependencies:** Tasks 5, 7, and 8

**Files likely touched:**

- `apps/api/src/operations.ts`
- `apps/api/src/operations.test.ts`
- `apps/api/src/backup.ts`
- `apps/api/src/node.ts`
- `.github/workflows/backup.yml`
- `docs/deployment/BACKUP-AND-RECOVERY.md`

**Estimated scope:** Large: 6 files

## Task 10: Show the owner a warning when backups fail or are overdue

**Description:** Make backup failures visible to the person responsible for the installation.

**Acceptance criteria:**

- [x] An additive migration stores backup outcomes and times
- [x] The production owner sees an accessible warning when the latest backup failed or no successful backup exists within 36 hours
- [x] The warning disappears after a successful backup
- [x] Other users and unauthenticated requests cannot read backup status
- [x] `node apps/api/dist/operations.js status` reports the same state

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/app.backup-status.test.ts apps/web/src/components/shell/backup-status.test.tsx`
- [x] Check failed, overdue, and healthy states in the browser

**Dependencies:** Task 9

**Files likely touched:**

- `packages/infra-db/migrations/0020_backup_status.postgres.sql`
- `packages/infra-db/src/migrate.ts`
- `apps/api/src/backup-status.ts`
- `apps/api/src/app.ts`
- `apps/web/src/components/shell/backup-status.tsx`
- `apps/web/src/app/app.tsx`

**Estimated scope:** Large: 6 files plus tests

## Checkpoint: Recovery

- [x] A restored synthetic database preserves all records and allows password and TOTP sign-in
- [x] Failed backups prevent upgrades, and failed restores leave the live database unchanged
- [x] Retention never removes the last valid backup

## Task 11: Store pending production imports in PostgreSQL and expire abandoned files

**Description:** Keep pending statement and migration files across restarts and include them in database backups.

**Acceptance criteria:**

- [ ] An additive migration stores temporary files in a private PostgreSQL table used by production on both runtimes
- [ ] Existing local pending files are copied and verified before originals are removed
- [ ] Commit, discard, and account deletion remove temporary files
- [ ] Pending files older than 7 days are removed, and expired previews cannot be committed partially
- [ ] Local development can continue using filesystem storage

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/app.import.test.ts apps/api/src/app.migration.test.ts packages/infra-db/src/temporary-files.test.ts`
- [ ] Restart an isolated production API with a pending import and confirm the import can still be committed

**Dependencies:** Task 9

**Files likely touched:**

- `packages/infra-db/migrations/0021_temporary_files.postgres.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/temporary-files.ts`
- `apps/api/src/import-export.ts`
- `apps/api/src/migration.ts`
- `apps/api/src/node.ts`
- `apps/api/src/operations.ts`

**Estimated scope:** Large: 7 files plus tests

## Task 12: Build and run the production container serving the web app and API

**Description:** Package the complete application into one portable production container.

**Acceptance criteria:**

- [ ] One image serves the web app, PWA assets, API, and health endpoints from the same origin
- [ ] Unknown API routes return JSON 404, client-side navigation returns the web app, and missing static files return 404
- [ ] The container listens on `0.0.0.0`, honours `PORT`, runs as non-root, and shuts down gracefully
- [ ] `/health/ready` returns 503 when the database is unavailable or migrations are pending
- [ ] Production Compose uses named volumes, publishes only the application on loopback, and runs scheduled backups
- [ ] The image excludes local secrets and user data and retains licence notices

**Verification:**

- [ ] `pnpm build`
- [ ] Build and run an isolated production Compose stack; register, enroll TOTP, post a transaction, download reports, and restart to confirm persistence

**Dependencies:** Tasks 4, 10, and 11

**Files likely touched:**

- `apps/api/Dockerfile`
- `apps/api/src/node.ts`
- `apps/api/src/static-web.ts`
- `apps/api/src/app.ts`
- `docker-compose.production.yml`
- `.dockerignore`

**Estimated scope:** Large: 6 files plus tests

## Task 13: Connect Cloudflare Workers to PostgreSQL, authentication, and financial routes

**Description:** Run the shared application on Cloudflare Workers using PostgreSQL.

**Acceptance criteria:**

- [ ] The Worker connects authentication, financial routes, and database-backed temporary files
- [ ] Database connections are created per invocation and closed afterwards
- [ ] Worker configuration requires no D1 database; optional Hyperdrive use disables query caching
- [ ] Missing configuration fails closed, and production migration and readiness checks apply
- [ ] Failed ledger postings roll back completely

**Verification:**

- [ ] `pnpm --filter @monvra/api build:worker`
- [ ] `pnpm --filter @monvra/api test:worker`
- [ ] `pnpm exec vitest run apps/api/src/worker.test.ts`

**Dependencies:** Tasks 1, 4, and 11

**Files likely touched:**

- `apps/api/src/worker.ts`
- `apps/api/src/worker.test.ts`
- `apps/api/src/app.ts`
- `apps/api/package.json`
- `packages/infra-files/src/index.ts`
- `wrangler.jsonc`

**Estimated scope:** Large: 6 files

## Task 14: Verify or document Cloudflare support for imports, reports, and webhooks

**Description:** Complete the Worker integration for features that depend on Node-specific APIs.

**Acceptance criteria:**

- [ ] CSV, XLSX, and Actual Budget imports, PDF and XLSX reports, and webhooks are tested in the local Workers runtime
- [ ] Supported PDF reports include Latin, Sinhala, and Tamil fonts
- [ ] Webhooks retain destination checks and do not follow redirects; delivery is disabled if equivalent checks are unavailable
- [ ] Unsupported features return a clear error without losing data or weakening security
- [ ] The feasibility record is updated, and a backup from each runtime restores into the other

**Verification:**

- [ ] `pnpm --filter @monvra/api test:worker`
- [ ] Restore synthetic backups between the local Worker and container databases

**Dependencies:** Tasks 12 and 13

**Files likely touched:**

- `apps/api/src/worker.ts`
- `apps/api/src/report-pdf.ts`
- `apps/api/src/migration-decode.ts`
- `apps/api/src/webhooks.ts`
- `docs/research/CLOUDFLARE-FEASIBILITY.md`

**Estimated scope:** Medium: 3–5 files

## Checkpoint: Cloud runtimes

- [ ] The production container serves the full app and preserves data after restart
- [ ] The local Cloudflare Worker runs every supported feature
- [ ] A backup restores successfully across the supported runtimes

## Task 15: Add access-control coverage across all API routes

**Description:** Review every API route and prevent new routes from being added without an access-control decision.

**Acceptance criteria:**

- [ ] Every registered route is classified as public, session-protected, enrolled-session-protected, or API-key-protected
- [ ] A route-inventory test fails when a new route is unclassified
- [ ] Tests cover unauthenticated users, unverified sessions, non-members, removed members, and viewer writes across all modules
- [ ] Any access-control defect found during the review is fixed with a regression test

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/app.access-control.test.ts`
- [ ] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Tasks 13 and 14

**Files likely touched:**

- `apps/api/src/app.access-control.test.ts`
- `apps/api/src/app.ts`
- `apps/api/src/workspace-access.ts`

**Estimated scope:** Medium: 3–5 files

## Task 16: Apply security headers, cache rules, and cross-origin protections on both runtimes

**Description:** Serve consistent browser security controls for the web app and API.

**Acceptance criteria:**

- [ ] Web and API responses on both runtimes include CSP, HSTS in production, and the other specified security headers
- [ ] Turnstile origins are allowed only when configured
- [ ] Account and financial API responses use `Cache-Control: no-store`; hashed assets are cacheable; HTML and the service worker revalidate
- [ ] Cookie-authenticated state-changing requests from foreign origins are rejected, while bearer-authenticated `/api/v1` requests continue to work
- [ ] The service worker does not cache API or health responses

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/security-headers.test.ts apps/api/src/app.security.test.ts apps/api/src/worker.test.ts`
- [ ] Inspect response headers from the production container and local Worker

**Dependencies:** Tasks 12 and 13

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/static-web.ts`
- `apps/api/src/worker.ts`
- `apps/api/src/app.security.test.ts`
- `apps/web/public/_headers`

**Estimated scope:** Medium: 3–5 files

## Task 17: Add request-size limits and shared rate limits

**Description:** Bound incoming requests and expensive operations across both runtimes.

**Acceptance criteria:**

- [ ] Ordinary API requests are limited to 2 MiB and migration requests to 12 MiB, including requests without `Content-Length`
- [ ] Existing maximum supported imports still fit within these limits
- [ ] Imports, migrations, report generation, and account export share a database-backed limit of 30 requests per user per minute
- [ ] Exceeded limits return 429 with `Retry-After`
- [ ] Client IP comes only from a configured trusted proxy or Cloudflare; spoofed forwarding headers are ignored

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/app.request-limits.test.ts apps/api/src/app.auth.test.ts`
- [ ] Test boundary-sized requests against the local API

**Dependencies:** Tasks 5 and 13

**Files likely touched:**

- `apps/api/src/request-limits.ts`
- `apps/api/src/app.request-limits.test.ts`
- `apps/api/src/app.ts`
- `apps/api/src/auth.ts`
- `packages/infra-db/migrations/0022_rate_limits.postgres.sql`
- `packages/infra-db/src/migrate.ts`

**Estimated scope:** Large: 6 files

## Task 18: Harden webhook delivery and add private structured request logs and generic errors

**Description:** Limit webhook abuse and make operational failures diagnosable without exposing private data.

**Acceptance criteria:**

- [ ] Webhook requests time out after 5 seconds
- [ ] Production webhooks refuse private, loopback, link-local, and metadata destinations, with connection pinning where supported to prevent DNS rebinding
- [ ] Request logs contain a generated request ID, route pattern, status, and duration, excluding query strings, bodies, cookies, and financial contents
- [ ] Unexpected errors return a generic response without stack traces
- [ ] Webhook failure does not undo a committed ledger transaction

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/app.developer-platform.test.ts apps/api/src/log.test.ts apps/api/src/app.security.test.ts`
- [ ] `pnpm --filter @monvra/api test:worker`

**Dependencies:** Tasks 14 and 16

**Files likely touched:**

- `apps/api/src/webhooks.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`
- `apps/api/src/app.ts`
- `apps/api/src/node.ts`
- `apps/api/src/worker.ts`

**Estimated scope:** Large: 6 files plus tests

## Task 19: Scope local transaction drafts to the user and workspace

**Description:** Prevent saved transaction drafts from appearing for another user or in another workspace.

**Acceptance criteria:**

- [ ] Drafts are stored and loaded by signed-in user and selected workspace
- [ ] Legacy unassigned drafts are preserved but not displayed automatically; the user can explicitly restore or delete them
- [ ] Switching users or workspaces does not show the previous draft
- [ ] Deleting an account removes that user's local drafts

**Verification:**

- [ ] `pnpm exec vitest run apps/web/src/lib/ledger-drafts.test.ts apps/web/src/components/ledger`
- [ ] Save and switch between drafts for two synthetic users and a household in the browser

**Dependencies:** Task 4

**Files likely touched:**

- `apps/web/src/lib/ledger-drafts.ts`
- `apps/web/src/lib/ledger-drafts.test.ts`
- `apps/web/src/components/ledger/transaction-form.tsx`
- `apps/web/src/components/auth/account-data.tsx`

**Estimated scope:** Medium: 3–5 files

## Task 20: Review account export and deletion and document least-privilege database roles

**Description:** Confirm that personal data is fully exported and deleted and that the application uses limited database permissions.

**Acceptance criteria:**

- [ ] Account export and deletion are checked against every current table, including temporary files, backup status, and rate limits
- [ ] Missing export or deletion behaviour is fixed with regression tests
- [ ] The deployment documentation defines separate migration and application database roles and their grants
- [ ] The application works with the restricted role, which cannot create schemas or roles

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/app.auth.test.ts apps/api/src/app.account-data.test.ts`
- [ ] Run the application against an isolated database using the restricted role

**Dependencies:** Tasks 11, 12, and 17

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.account-data.test.ts`
- `docs/deployment/DOCKER-DEPLOYMENT.md`
- `packages/infra-db/migrations`

**Estimated scope:** Medium: 3–5 files

## Checkpoint: Security

- [ ] Every API route is classified and tested for access control
- [ ] Both runtimes send the required security headers
- [ ] Drafts do not appear for another user or workspace

## Task 21: Audit and fix accessibility on sign-in, account, ledger, and import screens

**Description:** Audit the first group of screens against WCAG 2.2 AA and fix the violations.

**Acceptance criteria:**

- [ ] Registration, sign-in, authenticator enrollment and challenge, account settings, accounts, transactions, reconciliation, and imports are audited on desktop and mobile in light and dark themes
- [ ] Empty, loading, validation-error, and dialog states are included where relevant
- [ ] All axe violations are fixed
- [ ] Manual checks cover keyboard navigation, focus, form errors, 200% zoom, 320 CSS pixel reflow, and reduced motion

**Verification:**

- [ ] `pnpm --filter @monvra/web exec playwright test e2e/accessibility-core.spec.ts`
- [ ] Record automated and manual results in `docs/accessibility/AUDIT.md`

**Dependencies:** Tasks 10 and 19

**Files likely touched:**

- `apps/web/e2e/accessibility-core.spec.ts`
- `apps/web/src/components/auth/`
- `apps/web/src/components/ledger/`
- `apps/web/src/components/import/`
- `docs/accessibility/AUDIT.md`

**Estimated scope:** Large: multiple components; split further fixes by screen if needed

## Task 22: Audit and fix accessibility on the remaining financial and collaboration screens

**Description:** Complete the accessibility audit for the remaining application screens.

**Acceptance criteria:**

- [ ] Budgets, planning, investments, business, intelligence, reports, household, developer platform, and FX are audited on desktop and mobile in light and dark themes
- [ ] Empty, loading, validation-error, and dialog states are included where relevant
- [ ] All axe violations are fixed
- [ ] Manual checks cover keyboard navigation, dialog focus, charts and their numeric tables, 200% zoom, 320 CSS pixel reflow, and reduced motion

**Verification:**

- [ ] `pnpm --filter @monvra/web exec playwright test e2e/accessibility-modules.spec.ts`
- [ ] Record automated and manual results in `docs/accessibility/AUDIT.md`

**Dependencies:** Task 21

**Files likely touched:**

- `apps/web/e2e/accessibility-modules.spec.ts`
- `apps/web/src/components/`
- `docs/accessibility/AUDIT.md`

**Estimated scope:** Large: multiple components; split further fixes by screen if needed

## Task 23: Run container, Worker, browser, and restore-drill verification

**Description:** Verify the complete deployment and recovery flows together.

**Acceptance criteria:**

- [ ] The production container completes registration, TOTP, ledger posting, import, report download, restart, backup, and restore
- [ ] The local Worker completes the same core flow for supported features
- [ ] Cross-runtime restore preserves records and sign-in
- [ ] Existing and new desktop and mobile browser tests pass
- [ ] Hosted checks remain listed as pending until an authorised deployment

**Verification:**

- [ ] `pnpm test:e2e`
- [ ] `pnpm --filter @monvra/api test:worker`
- [ ] Perform a restore drill using only the recovery runbook

**Dependencies:** Tasks 15–22

**Files likely touched:**

- `apps/web/e2e/`
- `apps/api/src/worker.test.ts`
- `tasks/todo.md`

**Estimated scope:** Medium: 3–5 files

## Task 24: Update deployment, recovery, security, privacy, and architecture documentation

**Description:** Document the verified deployment, recovery, and security behaviour.

**Acceptance criteria:**

- [ ] Docker and cloud runbooks cover configuration, HTTPS, migrations, scheduling, upgrades, rollback, and current free-tier limits
- [ ] Backup documentation covers separate key storage, restore, retention, and reapplying account deletions after restoring an older backup
- [ ] A pilot-readiness checklist and incident-response procedure are added
- [ ] Architecture decisions and the capability map record PostgreSQL for both runtimes and preparation for cloud deployment
- [ ] README, CHANGELOG, security model, data model, and privacy draft match the implementation; circle onboarding remains blocked

**Verification:**

- [ ] `pnpm format:check`
- [ ] Follow the documented commands against an isolated local deployment
- [ ] Check relative documentation links

**Dependencies:** Task 23

**Files likely touched:**

- `docs/deployment/`
- `docs/architecture/`
- `docs/security/`
- `docs/research/FREE-INFRASTRUCTURE.md`
- `spec/capability-map.md`
- `README.md`
- `CHANGELOG.md`

**Estimated scope:** Large: documentation only

## Task 25: Review hardening against the spec

**Description:** Review the completed module and record evidence for every success criterion.

**Acceptance criteria:**

- [ ] Each of the 15 success criteria has recorded verification evidence
- [ ] Review findings are fixed and reverified
- [ ] All required verification gates pass
- [ ] E5 in `docs/FEATURE-CHECKLIST.md` reflects only verified capabilities
- [ ] Work remains on local `develop`, unpushed and undeployed

**Verification:**

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm format:check`
- [ ] `pnpm test:e2e`

**Dependencies:** Task 24

**Files likely touched:**

- `docs/FEATURE-CHECKLIST.md`
- `tasks/plan.md`
- `tasks/todo.md`

**Estimated scope:** Medium: 3–5 files

## Checkpoint: Complete

- [ ] Spec success criteria 1–15 are met, with any Cloudflare limitations recorded
- [ ] Lint, typecheck, unit tests, build, format check, and e2e tests pass
- [ ] E5 is updated only after verification
- [ ] Ready for review
