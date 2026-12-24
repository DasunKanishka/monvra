# Tasks: import-export — V1

Source spec: `spec/SPEC-import-export.md`  
Plan: `tasks/plan.md`

## Task 1: Add statement lines, integer amount parsing, and fingerprints

**Description:** Put host-independent import primitives in the domain package: a parsed statement line, decimal-string amount parsing into signed minor units, date parsing, and a stable fingerprint.

**Acceptance criteria:**

- [x] A decimal amount string becomes signed integer minor units using the currency exponent; a float or leftover fractional digit is rejected
- [x] A fingerprint is stable for the same account, date, amount, currency, and normalised description
- [x] An unreadable date or amount fails closed

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: `packages/domain` still has no host imports

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/import-line.ts`
- `packages/domain/src/import-line.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Parse mapped CSV statements

**Description:** Parse a CSV statement using an explicit column map for date, amount, and description. Do not hardcode one bank schema.

**Acceptance criteria:**

- [x] A mapped CSV yields statement lines with integer amounts and original descriptions
- [x] A missing map, missing column, or unreadable cell fails closed
- [x] Two different column layouts can be imported when each has its own map

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic CSV only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/csv-statement.ts`
- `packages/domain/src/csv-statement.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 3: Parse OFX and QFX statements

**Description:** Parse OFX-family statements, treating QFX as OFX with extensions that are reported when unread.

**Acceptance criteria:**

- [x] A synthetic OFX file yields dated lines with integer amounts and descriptions
- [x] A QFX file uses the same parser and reports unread extensions instead of dropping them silently
- [x] A missing required OFX field fails closed

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic OFX/QFX only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/ofx-statement.ts`
- `packages/domain/src/ofx-statement.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 4: Parse QIF statements

**Description:** Parse widely used QIF record layouts into statement lines without claiming a single official QIF specification.

**Acceptance criteria:**

- [x] A synthetic QIF file yields dated lines with integer amounts and descriptions
- [x] An unreadable required QIF field fails closed
- [x] Amounts stay integer minor units

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic QIF only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/qif-statement.ts`
- `packages/domain/src/qif-statement.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Parse CAMT.053 statements

**Description:** Parse ISO 20022 CAMT.053 statement entries into statement lines.

**Acceptance criteria:**

- [x] A synthetic CAMT.053 file yields dated lines with integer amounts, currency, and descriptions
- [x] A currency or required field that cannot be read fails closed
- [x] Amounts stay integer minor units

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic CAMT.053 only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/camt-statement.ts`
- `packages/domain/src/camt-statement.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Parse MT940 statements

**Description:** Parse documented MT940 statement lines into statement lines and report unread required fields.

**Acceptance criteria:**

- [x] A synthetic MT940 file yields dated lines with integer amounts and descriptions
- [x] An unreadable required MT940 field fails closed and is reported
- [x] Amounts stay integer minor units

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic MT940 only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/mt940-statement.ts`
- `packages/domain/src/mt940-statement.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 7: Add import-export migrations for PostgreSQL and D1

**Description:** Add explicit `0007_import_export` migrations for batches, lines, optional saved CSV maps, and an import origin on ledger transactions. Create no sample books.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create owner-scoped import tables with a unique fingerprint per financial account
- [x] `ledger_transaction` can record an import origin
- [x] Existing migrate tests still forbid sample inserts, and pre-import SQL still creates no import tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0007_import_export`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0007_import_export.postgres.sql`
- `packages/infra-db/migrations/0007_import_export.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Parsers keep integer minor units and fail closed on unreadable required fields
- [x] Fingerprints are stable for the same account, date, amount, currency, and description
- [x] Import migrations apply on PostgreSQL and insert no sample books
- [x] Review with human before HTTP and UI work

## Task 8: Add gated statement preview that does not change balances

**Description:** Let an enrolled user upload a statement for an existing account, store a preview batch, and review lines. Preview writes no journals.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can preview a mapped CSV against an existing account
- [x] Preview does not change the derived account balance; another user cannot read the batch

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated preview returns 401

**Dependencies:** Task 2, Task 7

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`
- `apps/api/src/log.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Commit a preview batch, skip lines, and skip duplicate fingerprints

**Description:** Commit unskipped preview lines as same-currency income or expense journals. Skip duplicates and user-skipped lines. Keep original amount, currency, and raw description.

**Acceptance criteria:**

- [ ] Commit posts balanced journals and changes the derived balance; a skipped line does not post
- [ ] A matching fingerprint already posted for that account is skipped and does not change the balance
- [ ] A failed commit leaves no partial journal; uncategorised lines use the system uncategorised accounts; a currency mismatch fails closed

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: PostgreSQL rollback leaves no orphan postings after a forced failure

**Dependencies:** Task 8

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`
- `apps/api/src/ledger.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Reverse a committed import batch without rewriting history

**Description:** Reverse every transaction a committed batch posted by writing reversing journals. Keep the original posted rows.

**Acceptance criteria:**

- [ ] Reversing a committed batch restores the previous derived balances
- [ ] The original posted journals stay immutable
- [ ] Another user cannot reverse the batch

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: reversed imported transactions remain visible as reversed history

**Dependencies:** Task 9

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 11: Accept OFX, QFX, QIF, CAMT.053, and MT940 uploads on the preview path

**Description:** Extend preview so the remaining V1 parsers can create a batch for an existing account. Unreadable required fields fail closed and are reported.

**Acceptance criteria:**

- [ ] An enrolled user can preview synthetic OFX or QFX, QIF, CAMT.053, and MT940 files
- [ ] Unreadable required fields fail closed and are reported on the batch
- [ ] Preview of those formats still does not change derived balances

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: a broken synthetic file returns an error and posts nothing

**Dependencies:** Task 3, Task 4, Task 5, Task 6, Task 8

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Import posting

- [ ] Preview leaves derived balances unchanged
- [ ] Commit posts balanced journals; a failed commit leaves no partial journal
- [ ] Re-import skips duplicates; reverse restores the previous derived balances

## Task 12: Add the signed-in import surface

**Description:** Replace the unavailable Imports state with upload, CSV mapping, preview, skip, commit, and reverse. Empty books stay empty. Budgets and reports remain unavailable.

**Acceptance criteria:**

- [ ] An enrolled user can map and preview a CSV, skip a line, commit, and see the derived balance
- [ ] Duplicate lines stay visible as skipped and do not change the balance
- [ ] Budgets and reports remain unavailable; empty books show no fake figures

**Verification:**

- [ ] `pnpm --filter @monvra/web test`
- [ ] Manual check: signed-in empty books show no invented figures before import

**Dependencies:** Task 9, Task 10, Task 11

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/import/import-panel.tsx`
- `apps/web/src/components/import/import-panel.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 13: Download posted transactions and include import records in export and deletion

**Description:** Let an enrolled user download posted transactions as CSV and JSON. Include import batches in account export, remove them on deletion, delete raw statement files after commit or discard, and audit commit and reverse.

**Acceptance criteria:**

- [ ] CSV and JSON downloads contain that user’s posted transactions and no other user’s rows
- [ ] Account export includes import batches; password-confirmed deletion removes those records
- [ ] Raw statement files are gone after commit or discard; commit and reverse write audit events without statement bodies in routine logs

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] `pnpm --filter @monvra/web test`

**Dependencies:** Task 9, Task 10, Task 12

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.import.test.ts`
- `apps/web/src/components/import/import-panel.tsx`
- `apps/web/src/components/auth/account-data.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 14: Restore a Monvra JSON books export into an empty owner workspace

**Description:** Let an enrolled user restore a previous Monvra JSON books export only when they have no financial accounts. Recreate accounts, categories, and posted books. Do not invent sample data.

**Acceptance criteria:**

- [ ] Restore into an empty owner workspace recreates the exported accounts and derived balances
- [ ] Restore is rejected when the owner already has a financial account
- [ ] Restore cannot write another user’s rows and does not insert sample books

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: a non-empty workspace keeps its existing books after a rejected restore

**Dependencies:** Task 13

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`
- `apps/web/src/components/import/import-panel.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Records

- [ ] Raw statement files are gone after commit or discard
- [ ] CSV and JSON downloads contain only that user’s posted transactions
- [ ] Restore does not invent sample books or overwrite another user’s rows

## Task 15: Add import e2e coverage and keep budgets and reports unavailable

**Description:** Cover the enrolled import path in Playwright: map a synthetic LKR CSV, commit, see the derived balance, re-import without doubling, and reverse the batch.

**Acceptance criteria:**

- [ ] Enrolled user imports a synthetic LKR CSV into a cash account and sees the derived balance
- [ ] Re-import does not double the balance; reverse restores the previous balance
- [ ] Keyboard can complete mapping and commit; budgets and reports remain unavailable
- [ ] axe or equivalent runs on the import screen

**Verification:**

- [ ] `pnpm test:e2e`
- [ ] Manual check: mobile viewport still reaches Imports

**Dependencies:** Task 12, Task 13, Task 14

**Files likely touched:**

- `apps/web/e2e/import.spec.ts`
- `apps/web/e2e/ledger.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 16: Update import-export docs, security model, privacy draft, and checklist

**Description:** Document statement import, mapping, dedupe, reversible batches, downloads, and restore. Mark B2 present only as file import/export. Leave B3 incomplete while third-party migration remains deferred. Do not claim PDF import.

**Acceptance criteria:**

- [ ] README, CHANGELOG, security model, and privacy draft describe import-export behaviour and raw-file deletion
- [ ] Feature checklist records B2 as import-export and leaves B3 incomplete
- [ ] Docs do not claim PDF import, bank aggregation, production deploy, or sample books

**Verification:**

- [ ] Manual check: docs do not claim PDF import, Actual/Firefly migration, or production deploy
- [ ] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 13, Task 15

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 17: Review import-export against the spec

**Description:** Run the import-export success criteria and fix gaps without expanding into PDF import, spreadsheets, transfer matching, budgets, or third-party migration.

**Acceptance criteria:**

- [ ] Spec success criteria 1–15 pass
- [ ] No PDF import, spreadsheet parser, bank credentials, transfer matching, budget, tag, household, sample books, or paid service was added
- [ ] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [ ] `pnpm test:e2e`
- [ ] Docker Compose import path
- [ ] Manual check: `resources/` remains gitignored

**Dependencies:** Task 16

**Files likely touched:**

- Import-export files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [ ] All acceptance criteria met
- [ ] Spec success criteria met
- [ ] Ready for review
