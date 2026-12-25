# Tasks: spreadsheet-import — V1

Source spec: `spec/SPEC-spreadsheet-import.md`  
Plan: `tasks/plan.md`

## Task 1: Verify a maintained AGPL-compatible spreadsheet library

**Description:** Check current official package docs, licence, and maintenance for a library that can read XLSX and, if supported, XLS. Record the chosen package. Add no dependency until that check is written down. If no compatible library can be verified, stop and report the gap.

**Acceptance criteria:**

- [x] The chosen package licence is compatible with `AGPL-3.0-or-later`
- [x] Official docs for reading worksheets, cached formula values, and workbook epoch are recorded
- [x] No spreadsheet dependency is added before that check

**Verification:**

- [x] Manual check: licence and docs sources are named with retrieval dates
- [x] Manual check: `package.json` still has no spreadsheet dependency until the check is accepted

**Dependencies:** None

**Files likely touched:**

- `docs/research/` note or an implementation comment in the later API task, after the check
- No application code in this task

**Estimated scope:** Small: research only

## Task 2: Convert spreadsheet serial dates

**Description:** Convert a spreadsheet serial to an ISO date using the documented 1900 or 1904 epoch. An unreadable serial fails closed. Domain helpers write no journal.

**Acceptance criteria:**

- [x] A known 1900-epoch serial becomes the matching ISO date
- [x] A 1904-epoch serial uses the 1904 epoch
- [x] An unreadable serial returns a failure and invents no date

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: date helpers write no journal

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/spreadsheet-date.ts`
- `packages/domain/src/spreadsheet-date.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Map extracted sheet rows onto statement lines

**Description:** Map already-extracted worksheet rows onto `ParsedStatementLine` using a user column map. Convert decimal text and numeric cells through the existing integer minor-unit parser. A missing mapped column, unreadable amount, or formula without a cached value fails closed.

**Acceptance criteria:**

- [x] A mapped LKR row becomes a statement line with integer minor units
- [x] A missing mapped column or unreadable amount fails closed
- [x] A formula cell with no cached value fails closed
- [x] `packages/domain` still has no host or spreadsheet-library imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: mapping helpers write no journal

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/spreadsheet-statement.ts`
- `packages/domain/src/spreadsheet-statement.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Domain

- [x] A mapped LKR sheet row becomes an integer statement line
- [x] An unreadable date, amount, or uncached formula fails closed
- [x] Domain spreadsheet helpers stay free of host and library imports
- [x] Review with human before HTTP and UI work

## Task 4: Allow `xls` and `xlsx` parser values

**Description:** Add PostgreSQL and D1 migrations that expand the `import_batch.parser` check to include `xls` and `xlsx`. Insert no sample batches.

**Acceptance criteria:**

- [x] PostgreSQL accepts `xls` and `xlsx` parser values
- [x] Matching D1 SQL exists
- [x] Migrations insert no sample import batch

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: existing parser values still apply

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**

- `packages/infra-db/migrations/0015_spreadsheet_import.postgres.sql`
- `packages/infra-db/migrations/0015_spreadsheet_import.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Preview a mapped spreadsheet through the existing import path

**Description:** Decode an uploaded XLS or XLSX workbook with the verified library, choose a worksheet, map columns, and create a preview batch through the existing import path. Preview writes no journal. Existing text parsers keep using `contents`.

**Acceptance criteria:**

- [x] An enrolled user can preview a synthetic LKR XLSX with a column map
- [x] Preview does not change derived balances
- [x] Existing CSV preview still works without `contentsBase64`
- [x] An encrypted, macro-bearing, or oversized workbook fails closed

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: spreadsheet preview writes no journal

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`
- `apps/api/package.json`

**Estimated scope:** Medium: 3-5 files

## Task 6: Store, commit, reverse, and delete spreadsheet bytes

**Description:** Store spreadsheet bytes as base64 until commit or discard, then delete them. Commit posts through the existing ledger path. Reverse writes reversing journals. Re-import skips duplicate fingerprints.

**Acceptance criteria:**

- [x] Commit posts an LKR expense and reverse restores the previous derived balance
- [x] Re-importing the same spreadsheet skips duplicates
- [x] Raw spreadsheet bytes are gone after commit or discard

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: existing CSV commit and reverse still work

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 7: Keep spreadsheet import behind session, workspace, and write-role gates

**Description:** Require an enrolled TOTP session for spreadsheet preview and commit. Honour workspace membership. A viewer cannot preview or commit. One member cannot import into another member's personal workspace.

**Acceptance criteria:**

- [x] Unauthenticated spreadsheet preview returns 401
- [x] A signed-in session without TOTP returns 403
- [x] A viewer cannot preview or commit, and one member cannot import into another member's personal books

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: existing text-import auth tests still pass

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/app.import.test.ts`
- `apps/api/src/import-export.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: API

- [x] Preview does not change a derived balance
- [x] Commit posts an LKR expense and reverse restores the previous balance
- [x] Re-import skips duplicates
- [x] Unauthenticated spreadsheet preview returns 401

## Task 8: Offer XLS and XLSX on the import surface with sheet choice and mapping

**Description:** Let the signed-in user choose XLS or XLSX, upload a workbook, pick a worksheet, map columns, preview, skip, commit, and reverse. Keep the existing CSV mapping path. Do not claim PDF import.

**Acceptance criteria:**

- [x] The import surface offers XLS and XLSX beside the existing parsers
- [x] Spreadsheet mapping uses the same date, amount, and description controls as CSV
- [x] Existing CSV import still works
- [x] PDF import stays unclaimed

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can choose a sheet and map columns

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/components/import/import-panel.tsx`
- `apps/web/src/components/import/import-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Surfaces

- [x] Existing CSV import still works
- [x] Keyboard can map and commit a spreadsheet
- [x] Empty books stay empty until the user imports or posts

## Task 9: Add spreadsheet-import e2e coverage

**Description:** Cover the enrolled spreadsheet path in Playwright: import a synthetic LKR XLSX, see the derived balance, re-import without doubling, and reverse the batch. Keep the existing CSV import e2e passing.

**Acceptance criteria:**

- [x] An enrolled user can import a synthetic LKR XLSX and see the derived balance
- [x] Re-import does not double the balance; reverse restores it
- [x] axe or equivalent runs on the import screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches import

**Dependencies:** Task 6, Task 8

**Files likely touched:**

- `apps/web/e2e/import.spec.ts`

**Estimated scope:** Small: 1-2 files

## Task 10: Update spreadsheet-import docs, security model, privacy draft, and checklist

**Description:** Document XLS and XLSX import, the reused preview and commit path, deleted raw workbooks, and remaining later modules. Mark B2 spreadsheet import present only after the criteria pass. PDF import stays unclaimed.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe spreadsheet import and remaining later modules
- [x] Feature checklist records B2 spreadsheet import as present only after the criteria pass
- [x] Docs do not claim PDF import, sample books, or production deploy

**Verification:**

- [x] Manual check: docs do not claim PDF import or sample books
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 7, Task 9

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 11: Review spreadsheet-import against the spec

**Description:** Run the spreadsheet-import success criteria and fix gaps without expanding into PDF import, third-party migration, sample books, or production hardening.

**Acceptance criteria:**

- [x] Spec success criteria 1–14 pass
- [x] No PDF import, sample books, floating-point money, or unverified spreadsheet library was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose spreadsheet-import path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 10

**Files likely touched:**

- Spreadsheet-import files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
