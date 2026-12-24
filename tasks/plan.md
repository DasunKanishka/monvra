# Implementation Plan: import-export — V1

Source spec: `spec/SPEC-import-export.md`

## Overview

Add a file path into the ledger: parse synthetic statements, map CSV columns, preview without posting, commit reversible batches, skip duplicate fingerprints, download posted transactions as CSV or JSON, and restore a Monvra JSON books export into an empty owner workspace. Dogfood on local/Docker PostgreSQL. Do not import PDF or spreadsheets, match transfers, request bank credentials, or invent sample books.

## Architecture Decisions

These follow the approved import-export spec, the data model, ADR-003, ADR-004, and ADR-007.

- Domain owns statement line types, integer amount and date parsing, fingerprints, and host-independent parsers for CSV, OFX/QFX, QIF, CAMT.053, and MT940. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Fingerprints are SHA-256 of account id, posted date, signed minor units, currency, and a normalised description. The unique key is per financial account.
- Import and export rows belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- CSV has no shared bank schema. The user maps date, amount, and description columns per file. Other parsers fail closed when a required field is unreadable and report the failure.
- Preview stores a batch and lines, and may keep the raw statement in `@monvra/infra-files` until commit or discard. Preview does not write journals or change derived balances.
- Commit posts each unskipped, non-duplicate line as a same-currency income or expense through the existing ledger journal builders. A positive amount is income; a negative amount is expense. Uncategorised lines use the system uncategorised accounts. Currency must match the destination account.
- Duplicate fingerprints already posted for that account are skipped. Re-import does not change balances.
- Batch reverse writes reversing journals for transactions that batch posted. Posted history stays in place.
- After commit or discard, the raw statement file is deleted. The batch keeps hash, parser, account, fingerprints, and status.
- Import schema lands through Monvra migration `0007_import_export` for PostgreSQL and D1. `ledger_transaction` gains an import origin. Existing migrate tests that inspect pre-import SQL keep forbidding sample inserts.
- Import, export, and restore endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403.
- CSV and JSON downloads contain posted transactions for the owner. Account export includes import batches. Password-confirmed deletion removes those rows.
- JSON restore is allowed only into an empty owner workspace: no financial accounts yet. It recreates accounts, categories, and posted books from a previous Monvra export. It does not invent sample books or write another user’s rows.
- The signed-in shell opens Imports. Budgets and reports stay unavailable.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
amount, date, fingerprint domain
        │
        ├── CSV mapping parser
        ├── OFX/QFX parser
        └── QIF, CAMT.053, MT940 parsers
                │
                ▼
        import-export migrations
                │
                ▼
        preview API (no posting)
                │
                ├── commit, skip, dedupe
                ├── reverse batch
                └── remaining parser uploads
                        │
                        ├── import UI
                        ├── CSV/JSON download, export, deletion
                        └── JSON restore
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Add statement lines, integer amount parsing, and fingerprints
- [x] Task 2: Parse mapped CSV statements
- [x] Task 3: Parse OFX and QFX statements
- [x] Task 4: Parse QIF statements
- [x] Task 5: Parse CAMT.053 statements
- [x] Task 6: Parse MT940 statements
- [x] Task 7: Add import-export migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Parsers keep integer minor units and fail closed on unreadable required fields
- [x] Fingerprints are stable for the same account, date, amount, currency, and description
- [x] Import migrations apply on PostgreSQL and insert no sample books
- [x] Review with human before HTTP and UI work

### Phase 2: Preview and commit

- [x] Task 8: Add gated statement preview that does not change balances
- [x] Task 9: Commit a preview batch, skip lines, and skip duplicate fingerprints
- [x] Task 10: Reverse a committed import batch without rewriting history
- [x] Task 11: Accept OFX, QFX, QIF, CAMT.053, and MT940 uploads on the preview path

### Checkpoint: Import posting

- [x] Preview leaves derived balances unchanged
- [x] Commit posts balanced journals; a failed commit leaves no partial journal
- [x] Re-import skips duplicates; reverse restores the previous derived balances

### Phase 3: UI, export, restore

- [x] Task 12: Add the signed-in import surface
- [ ] Task 13: Download posted transactions and include import records in export and deletion
- [ ] Task 14: Restore a Monvra JSON books export into an empty owner workspace

### Checkpoint: Records

- [ ] Raw statement files are gone after commit or discard
- [ ] CSV and JSON downloads contain only that user’s posted transactions
- [ ] Restore does not invent sample books or overwrite another user’s rows

### Phase 4: Verification and docs

- [ ] Task 15: Add import e2e coverage and keep budgets and reports unavailable
- [ ] Task 16: Update import-export docs, security model, privacy draft, and checklist
- [ ] Task 17: Review import-export against the spec

### Checkpoint: Complete

- [ ] Spec success criteria 1–15 are met
- [ ] No PDF import, spreadsheet parser, bank credentials, transfer matching, budgets, tags, or sample books were added
- [ ] Ready for review

## Parallelization Opportunities

- Tasks 2 through 6 can proceed in parallel after Task 1 if they do not share one source file.
- Task 7 can start after Task 1 if table names are already chosen.
- Task 12 depends on Tasks 8–11. Task 13 can start after Task 9.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Parser treats a decimal amount as a float | High | Parse from the decimal string into integer minor units; reject leftover fractional digits beyond the currency exponent |
| CSV mapping silently accepts the wrong columns | High | Require explicit date, amount, and description mapping; fail closed when a mapped cell is empty or unreadable |
| Commit posts some lines and then fails | High | One SQL transaction for the batch; rollback leaves no journal |
| Duplicate detection uses a weak key | High | Unique fingerprint per financial account; re-import tests cover the same file and an overlapping statement |
| Raw statements linger or leak into logs | High | Delete the file after commit or discard; redact statement bodies, payees, and amounts from routine logs |
| Restore writes into a workspace that already has books | High | Allow restore only when the owner has no financial accounts |
| QFX or MT940 fields are dropped without a report | Medium | Record unreadable required fields as batch errors; do not post those lines |
| Temporary file store is string-only | Medium | V1 statements are text; keep PDF and spreadsheets deferred |

## Open Questions

None blocking. The approved spec already settled the V1 parser set, income-or-expense posting, raw-file deletion, Monvra JSON restore, and per-user ownership.
