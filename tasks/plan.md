# Implementation Plan: third-party-migration — V1

Source spec: `spec/SPEC-third-party-migration.md`

## Overview

Add Actual Budget and Firefly III migration into an empty selected workspace. The user uploads an Actual export zip or Firefly CSV set, previews mapped accounts, transactions, categories, budgets, tags, and opening balances, reads the unsupported-field report, and commits ordinary ledger and budget records. Existing statement import, Monvra JSON restore, and spreadsheet import stay unchanged. Dogfood on local/Docker PostgreSQL. Do not add YNAB import, live third-party API sync, rule or bill mapping, merge into a non-empty workspace, sample books, floating-point money, or a zip or SQLite library whose licence is unverified.

## Architecture Decisions

These follow the approved third-party-migration spec, the import-export and spreadsheet-import contracts, household workspace access, ADR-003, and ADR-004.

- Domain owns Actual date and amount conversion, Firefly decimal-amount conversion, and mapping of already-extracted Actual rows and Firefly CSV rows onto migration drafts plus an unsupported-field report. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, Better Auth, exceljs, and any zip or SQLite library.
- The API owns zip extraction, SQLite reads, and CSV decoding. Task 1 verifies maintained AGPL-compatible packages before any dependency is added. If no such libraries can be verified, the module stops and reports the gap.
- Preview and commit use additive routes: `POST /api/import/migration/preview`, `POST /api/import/migration/:id/commit`, and `POST /api/import/migration/:id/discard`. Existing statement preview, commit, reverse, restore, and spreadsheet routes stay on their current paths.
- Preview body sends `source` (`actual` \| `firefly`) and `contentsBase64` for an Actual zip, or Firefly files as `{ name, contents }` text parts. Firefly transactions CSV is required. Accounts, categories, budgets, and tags CSVs are optional companions.
- `FileStore` stays a string store. Migration bytes are stored as base64 until commit or discard, then deleted.
- Decoded Actual zip size is capped at 8 MiB because official Actual exports keep mutation history. Each Firefly CSV stays within the existing 512,000-character text-statement cap. An oversized upload fails closed.
- Actual amounts are integers multiplied by 100. Firefly amounts are decimal strings. Both convert through the destination currency exponent and persist as integer minor units. Extra fraction digits fail closed.
- Actual `YYYYMMDD` integers become ISO dates. Firefly timestamps keep the calendar date. An unreadable date fails closed.
- Currency comes from Firefly `currency_code` or Actual `defaultCurrencyCode`. A missing source currency uses the signed-in user's primary-currency preference. A later row whose currency does not match its destination account fails closed. Cross-currency transfers use the existing FX snapshot path.
- Migration requires an empty selected workspace: no financial account. A non-empty workspace fails closed. Commit is atomic. A failed commit leaves the workspace empty. Statement-batch reverse does not undo a migration.
- Commit writes through existing ledger posting and budgeting create paths. Transfers, splits, and opening balances post with the existing journal builders. Uncategorised lines use the system uncategorised accounts.
- Rules, bills, recurring items, goals or piggy banks, loans, schedules, bank-sync metadata, attachments, tombstoned Actual rows, and other unsupported fields are listed in the preview report. They are not imported.
- Migration records store workspace id, actor user id, source, file hash, status, and report items if a new table is required. PostgreSQL and D1 SQL both exist. No sample rows are inserted.
- Migration reuses enrolled-session, workspace, and write-role gates. A viewer cannot preview or commit. A missing workspace header uses the personal workspace.
- Existing CSV, OFX-family, XLSX import, fingerprints, commit, reverse, export, and Monvra JSON restore stay on the current path.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Later modules stay later.

## Dependency Graph

```
licence-checked zip and SQLite libraries
        │
        ├── Actual and Firefly date and amount conversion
        │
        ▼
mapped migration drafts and unsupported-field report
        │
        ▼
migration batch tables, if required
        │
        ├── preview decode, store, empty-workspace check
        ├── commit through ledger and budgeting paths
        ├── auth, workspace, and viewer gates
        └── import UI: Actual zip, Firefly CSVs, report, commit
                │
                ▼
        e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Library and domain

- [x] Task 1: Verify maintained AGPL-compatible zip and SQLite libraries
- [x] Task 2: Convert Actual and Firefly dates and amounts
- [x] Task 3: Map extracted Actual and Firefly rows onto migration drafts

### Checkpoint: Domain

- [x] A mapped LKR Actual or Firefly row becomes an integer migration transaction
- [x] An unreadable date or amount fails closed
- [x] Unsupported fields are reported and not imported
- [x] Domain migration helpers stay free of host and library imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and API

- [x] Task 4: Add migration batch tables if required
- [x] Task 5: Preview an Actual zip or Firefly CSV set without writing books
- [x] Task 6: Commit mapped books into an empty workspace and delete upload bytes
- [x] Task 7: Keep migration behind session, workspace, write-role, and empty-workspace gates

### Checkpoint: API

- [x] Preview does not change a derived balance
- [x] Commit into an empty workspace posts LKR books
- [x] A non-empty workspace is rejected
- [x] Unauthenticated migration preview returns 401

### Phase 3: UI

- [x] Task 8: Offer Actual and Firefly migration on the import surface

### Checkpoint: Surfaces

- [x] Existing CSV import and Monvra JSON restore still work
- [x] Keyboard can preview and commit a migration
- [x] Empty books stay empty until the user migrates, imports, or posts

### Phase 4: Verification and docs

- [x] Task 9: Add third-party-migration e2e coverage
- [x] Task 10: Update migration docs, security model, privacy draft, and checklist
- [x] Task 11: Review third-party-migration against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–14 are met
- [x] No YNAB import, live third-party sync, rule or bill mapping, sample books, floating-point money, or unverified zip or SQLite library was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 and 3 can proceed after Task 1 if they do not share one source file. Task 3 depends on Task 2 if row mapping calls date or amount conversion.
- Task 4 depends on Tasks 1 through 3. Task 5 depends on Task 4. Task 6 depends on Task 5. Task 7 can land with Task 5 if the existing import gates stay in place.
- Task 8 depends on Task 5.
- Do not parallelize restore and migration empty-workspace checks in `apps/api/src/import-export.ts`.
- Do not parallelize migration registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| An Actual or Firefly amount is persisted as a float | High | Convert through the destination exponent and reuse integer minor units; unit tests reject extra fraction digits |
| An unsupported rule or bill is silently dropped | High | Preview report lists every unsupported field; domain tests fail if a mapped draft contains a rule or bill |
| A migration merges into a workspace that already has accounts | High | Reuse the restore empty-workspace check before preview and commit |
| Binary zip bytes are logged or kept after commit | High | Store base64 only until commit or discard; log-redaction and delete tests cover the file key |
| Existing restore or statement import breaks after migration routes land | Medium | Restore and CSV tests keep their current request shapes |
| A viewer migrates into a household | High | Migration preview uses the existing write-role gate |
| An unverified zip or SQLite package is added | High | Task 1 records licence and maintenance before `pnpm add` |
| An Actual export exceeds the statement size cap | Medium | Migration zip cap is 8 MiB; oversized uploads fail closed |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: domain maps extracted rows, the API decodes zips and CSVs after a licence check, migration uses additive preview and commit routes, `FileStore` stays a string store, Actual zip cap is 8 MiB, migration lands only in an empty workspace, and existing import and restore stay unchanged. Correct a library, upload, or size-cap rule now if it is wrong.
