# Tasks: third-party-migration — V1

Source spec: `spec/SPEC-third-party-migration.md`  
Plan: `tasks/plan.md`

## Task 1: Verify maintained AGPL-compatible zip and SQLite libraries

**Description:** Check current official package docs, licence, and maintenance for libraries that can read an Actual export zip and its `db.sqlite` file. Record the chosen packages. Add no dependency until that check is written down. If no compatible libraries can be verified, stop and report the gap.

**Acceptance criteria:**

- [x] Each chosen package licence is compatible with `AGPL-3.0-or-later`
- [x] Official docs for zip extraction and read-only SQLite access are recorded
- [x] No zip or SQLite dependency is added before that check

**Verification:**

- [x] Manual check: licence and docs sources are named with retrieval dates
- [x] Manual check: `package.json` still has no zip or SQLite dependency until the check is accepted

**Dependencies:** None

**Files likely touched:**

- `docs/research/` note after the check
- No application code in this task

**Estimated scope:** Small: research only

## Task 2: Convert Actual and Firefly dates and amounts

**Description:** Convert an Actual `YYYYMMDD` integer to an ISO date, convert an Actual amount stored as integer times 100 through the destination currency exponent, and convert a Firefly decimal amount string through the same exponent. An unreadable date or amount fails closed. Domain helpers write no journal.

**Acceptance criteria:**

- [x] A known Actual `YYYYMMDD` integer becomes the matching ISO date
- [x] An Actual LKR amount stored as times 100 becomes integer minor units
- [x] A Firefly LKR decimal amount becomes integer minor units
- [x] An unreadable date, extra fraction digits, or unknown currency returns a failure and invents no figure

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: conversion helpers write no journal

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/migration-amount.ts`
- `packages/domain/src/migration-amount.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Map extracted Actual and Firefly rows onto migration drafts

**Description:** Map already-extracted Actual table rows and Firefly CSV rows onto migration drafts for accounts, transactions, categories, budgets, tags, and opening balances. Report unsupported fields. Tombstoned Actual rows are omitted and counted. Domain helpers write no journal.

**Acceptance criteria:**

- [x] A mapped LKR Actual or Firefly set becomes drafts with integer minor units
- [x] Transfers, splits, and opening balances keep their ledger kinds
- [x] Rules, bills, goals, loans, and other unsupported fields appear in the report and are not imported
- [x] `packages/domain` still has no host, zip, or SQLite imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: mapping helpers write no journal

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/migration-map.ts`
- `packages/domain/src/migration-map.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain

- [x] A mapped LKR Actual or Firefly row becomes an integer migration transaction
- [x] An unreadable date or amount fails closed
- [x] Unsupported fields are reported and not imported
- [x] Domain migration helpers stay free of host and library imports
- [x] Review with human before HTTP and UI work

## Task 4: Add migration batch tables if required

**Description:** Add PostgreSQL and D1 migrations for a migration batch and report items if preview and commit need persisted status. Insert no sample rows. If existing import tables can store the same facts without a schema change, record that decision and skip new tables.

**Acceptance criteria:**

- [x] PostgreSQL can store a preview or committed migration status, or the plan records that no new table is required
- [x] Matching D1 SQL exists if a schema change is required
- [x] Migrations insert no sample migration batch

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: existing import and restore tables still apply

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**

- `packages/infra-db/migrations/0016_third_party_migration.postgres.sql`
- `packages/infra-db/migrations/0016_third_party_migration.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Preview an Actual zip or Firefly CSV set without writing books

**Description:** Decode an uploaded Actual zip or Firefly CSV set with the verified libraries, map rows through the domain helpers, and store a preview. Preview writes no journal and creates no account, category, budget, or tag. Existing statement and restore routes keep their current request shapes.

**Acceptance criteria:**

- [x] An enrolled user can preview a synthetic LKR Actual zip
- [x] An enrolled user can preview a synthetic LKR Firefly transactions CSV, with optional companion CSVs
- [x] Preview does not change derived balances
- [x] An encrypted, unreadable, incomplete, or oversized upload fails closed

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: migration preview writes no journal

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/migration-decode.ts`
- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`
- `apps/api/package.json`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Commit mapped books into an empty workspace and delete upload bytes

**Description:** Store migration bytes as base64 until commit or discard, then delete them. Commit writes accounts, categories, transactions, budgets, and tags through the existing ledger and budgeting paths. A failed commit leaves the workspace empty.

**Acceptance criteria:**

- [x] Commit into an empty workspace posts LKR books and derived balances
- [x] A failed commit leaves the workspace empty
- [x] Raw migration bytes are gone after commit or discard
- [x] Existing CSV import and Monvra JSON restore still work

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: statement-batch reverse does not undo a migration

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 7: Keep migration behind session, workspace, write-role, and empty-workspace gates

**Description:** Require an enrolled TOTP session for migration preview and commit. Honour workspace membership. A viewer cannot preview or commit. One member cannot migrate into another member's personal workspace. A workspace that already has a financial account is rejected.

**Acceptance criteria:**

- [x] Unauthenticated migration preview returns 401
- [x] A signed-in session without TOTP returns 403
- [x] A viewer cannot preview or commit, and one member cannot migrate into another member's personal books
- [x] A non-empty workspace rejects migration

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: existing restore empty-workspace tests still pass

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/app.import.test.ts`
- `apps/api/src/import-export.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: API

- [x] Preview does not change a derived balance
- [x] Commit into an empty workspace posts LKR books
- [x] A non-empty workspace is rejected
- [x] Unauthenticated migration preview returns 401

## Task 8: Offer Actual and Firefly migration on the import surface

**Description:** Let the signed-in user choose Actual or Firefly, upload the official export files, preview mapped books, read the unsupported-field report, and commit. Keep existing statement import and Monvra JSON restore. Do not claim YNAB import.

**Acceptance criteria:**

- [x] The import surface offers Actual and Firefly migration beside existing import and restore
- [x] Preview shows mapped books and the unsupported-field report
- [x] Existing CSV import and Monvra JSON restore still work
- [x] YNAB import stays unclaimed

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can preview and commit a migration

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/components/import/import-panel.tsx`
- `apps/web/src/components/import/import-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Surfaces

- [x] Existing CSV import and Monvra JSON restore still work
- [x] Keyboard can preview and commit a migration
- [x] Empty books stay empty until the user migrates, imports, or posts

## Task 9: Add third-party-migration e2e coverage

**Description:** Cover the enrolled migration path in Playwright: migrate a synthetic LKR Actual zip into an empty workspace, see the derived balance, and see at least one reported unsupported field. Keep the existing CSV import and restore e2e passing.

**Acceptance criteria:**

- [x] An enrolled user can migrate a synthetic LKR Actual zip and see the derived balance
- [x] The preview or result shows at least one reported unsupported field
- [x] axe or equivalent runs on the import screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches import

**Dependencies:** Task 6, Task 8

**Files likely touched:**

- `apps/web/e2e/import.spec.ts`

**Estimated scope:** Small: 1-2 files

## Task 10: Update migration docs, security model, privacy draft, and checklist

**Description:** Document Actual and Firefly migration, the empty-workspace rule, the unsupported-field report, deleted raw uploads, and remaining later modules. Mark B3 present only after the criteria pass.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe Actual and Firefly migration and remaining later modules
- [x] Feature checklist records B3 as present only after the criteria pass
- [x] Docs do not claim YNAB import, live third-party sync, sample books, or production deploy

**Verification:**

- [x] Manual check: docs do not claim YNAB import or sample books
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 7, Task 9

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 11: Review third-party-migration against the spec

**Description:** Run the third-party-migration success criteria and fix gaps without expanding into YNAB import, live third-party sync, rule or bill mapping, sample books, or production hardening.

**Acceptance criteria:**

- [x] Spec success criteria 1–14 pass
- [x] No YNAB import, live third-party sync, rule or bill mapping, sample books, floating-point money, or unverified zip or SQLite library was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose migration path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 10

**Files likely touched:**

- Third-party-migration files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
