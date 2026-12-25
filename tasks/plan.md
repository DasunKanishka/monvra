# Implementation Plan: spreadsheet-import — V1

Source spec: `spec/SPEC-spreadsheet-import.md`

## Overview

Add XLS and XLSX statement import on the existing preview, commit, duplicate-skip, skip, and reverse path. The user uploads a workbook, chooses a worksheet, maps date, amount, and description columns, previews integer postings, and commits a reversible batch. Existing CSV, OFX, QFX, QIF, CAMT.053, and MT940 import stays unchanged. Dogfood on local/Docker PostgreSQL. Do not add PDF import, a hardcoded bank schema, floating-point money, sample books, or a spreadsheet library whose licence is unverified.

## Architecture Decisions

These follow the approved spreadsheet-import spec, the import-export contract, household workspace access, ADR-003, and ADR-004.

- Domain owns serial-date conversion, decimal-amount conversion from extracted cell text, and mapping of already-extracted sheet rows onto `ParsedStatementLine`. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, Better Auth, and the spreadsheet library.
- The API owns workbook decoding. Task 1 verifies a maintained AGPL-compatible package before any dependency is added. If no such package can be verified, the module stops and reports the gap.
- Spreadsheet preview stays on `POST /api/import/preview`. Text parsers keep sending `contents`. Spreadsheet parsers send `contentsBase64`, an optional worksheet name, and the same date/amount/description mapping used for CSV. A missing worksheet uses the first sheet.
- `FileStore` stays a string store. Spreadsheet bytes are stored as base64 until commit or discard, then deleted. Text statements keep the current utf8 path.
- Decoded spreadsheet size is capped at 512 KiB. The existing text-statement cap stays 512,000 characters.
- Amounts persist as integer minor units through the existing `parseSignedMajorToMinor` path. A numeric cell is converted to a decimal string using the destination currency exponent. A formula cell uses its cached value. A formula with no cached value fails closed.
- Dates accept the existing ISO statement date or a spreadsheet serial converted with the workbook epoch, defaulting to the 1900 epoch when the workbook does not declare 1904. An unreadable date fails closed.
- Password-protected, encrypted, or macro-bearing workbooks fail closed. Unreadable required cells are reported. They are not silently dropped.
- Parser values `xls` and `xlsx` are added to the existing `import_batch.parser` check on PostgreSQL and D1. No sample batches are inserted.
- Spreadsheet import reuses enrolled-session, workspace, and write-role gates. A viewer cannot preview or commit. A missing workspace header uses the personal workspace.
- Existing CSV and OFX-family import, fingerprints, commit, reverse, export, and restore stay on the current path.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Later modules stay later.

## Dependency Graph

```
licence-checked spreadsheet library
        │
        ├── serial dates and mapped sheet rows
        │
        ▼
parser check for xls and xlsx
        │
        ├── spreadsheet preview, store, commit, reverse
        ├── auth, workspace, and viewer gates
        └── import UI: file bytes, sheet choice, mapping
                │
                ▼
        e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Library and domain

- [x] Task 1: Verify a maintained AGPL-compatible spreadsheet library
- [x] Task 2: Convert spreadsheet serial dates
- [x] Task 3: Map extracted sheet rows onto statement lines

### Checkpoint: Domain

- [x] A mapped LKR sheet row becomes an integer statement line
- [x] An unreadable date, amount, or uncached formula fails closed
- [x] Domain spreadsheet helpers stay free of host and library imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and API

- [x] Task 4: Allow `xls` and `xlsx` parser values
- [x] Task 5: Preview a mapped spreadsheet through the existing import path
- [x] Task 6: Store, commit, reverse, and delete spreadsheet bytes
- [x] Task 7: Keep spreadsheet import behind session, workspace, and write-role gates

### Checkpoint: API

- [x] Preview does not change a derived balance
- [x] Commit posts an LKR expense and reverse restores the previous balance
- [x] Re-import skips duplicates
- [x] Unauthenticated spreadsheet preview returns 401

### Phase 3: UI

- [x] Task 8: Offer XLS and XLSX on the import surface with sheet choice and mapping

### Checkpoint: Surfaces

- [x] Existing CSV import still works
- [x] Keyboard can map and commit a spreadsheet
- [x] Empty books stay empty until the user imports or posts

### Phase 4: Verification and docs

- [x] Task 9: Add spreadsheet-import e2e coverage
- [x] Task 10: Update spreadsheet-import docs, security model, privacy draft, and checklist
- [x] Task 11: Review spreadsheet-import against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–14 are met
- [x] No PDF import, sample books, floating-point money, or unverified spreadsheet library was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 and 3 can proceed after Task 1 if they do not share one source file. Task 3 depends on Task 2 if row mapping calls serial-date conversion.
- Task 4 depends on Tasks 1 through 3. Task 5 depends on Task 4. Task 6 depends on Task 5. Task 7 can land with Task 5 if the existing import gates stay in place.
- Task 8 depends on Task 5.
- Do not parallelize parser-enum changes in `apps/api/src/import-export.ts`.
- Do not parallelize migration registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A spreadsheet amount is persisted as a float | High | Convert cells to decimal strings and reuse `parseSignedMajorToMinor`; unit tests reject extra fraction digits |
| A formula without a cached value invents a figure | High | Domain tests fail closed when the cached value is missing |
| Binary workbook bytes are logged or kept after commit | High | Store base64 only until commit or discard; log-redaction and delete tests cover the file key |
| The parser check still rejects `xlsx` after UI work | High | Migration 0015 lands before the preview route accepts spreadsheet parsers |
| Existing CSV import breaks after the preview schema grows | Medium | CSV tests keep sending `contents` without `contentsBase64` |
| A viewer imports into a household | High | Spreadsheet preview uses the existing write-role gate |
| An unverified spreadsheet package is added | High | Task 1 records licence and maintenance before `pnpm add` |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: domain maps extracted rows, the API decodes workbooks after a licence check, spreadsheet preview sends base64, `FileStore` stays a string store, parser values `xls` and `xlsx` are added, and existing text import stays unchanged. Correct a library, upload, or epoch rule now if it is wrong.
