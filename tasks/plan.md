# Implementation Plan: fx — V1

Source spec: `spec/SPEC-fx.md`

## Overview

Add a manual multi-currency foundation before the ledger exists: ISO currency catalogue and minor-unit exponents, per-user dated rate history, integer-ratio conversion, immutable snapshots, and signed-in rate-book and conversion surfaces. Dogfood on local/Docker PostgreSQL. Do not scrape CBSL, add a paid FX feed, post journals, or invent balances.

## Architecture Decisions

These follow the approved FX spec, ADR-006, and the existing identity gate.

- Domain owns catalogue lookup, decimal-string to integer-ratio parsing, inverse rates, dated lookup, and conversion. `packages/domain` stays host-independent.
- Rates and snapshots belong to the signed-in user. Every FX query filters by that user id.
- Quote convention: `numerator / denominator` quote-major units per 1 base-major unit. Persist reduced positive integers, never IEEE-754 floats.
- Conversion uses integer arithmetic and rounds half away from zero to the target minor unit. Original amount and currency stay on the snapshot.
- Lookup uses the latest rate on or before the requested date, then the inverse of the opposite pair. Same-currency conversion needs no stored rate. A missing rate fails closed.
- History is append-only. Snapshots are immutable. A preference-currency change does not rewrite them.
- V1 sources are `manual` and `user_override`. A provider port exists; only the manual book is implemented.
- FX schema lands through Monvra migrations for PostgreSQL and D1. Catalogue rows are seeded from the cited exponent source. No sample user rates are inserted.
- FX endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403.
- After the catalogue exists, identity preference writes accept only catalogue codes.
- Account export includes FX records. Deletion removes them through `ON DELETE CASCADE` from `"user"`.
- Work stays on `develop`. `master` stays protected. Ledger, imports, budgets, and reports stay unavailable.

## Dependency Graph

```
currency catalogue + integer rate/conversion domain
        │
        ▼
FX migrations (Postgres + D1) + catalogue seed
        │
        ▼
rate history API (enrolled session, owner filter)
        │
        ├── rate-book UI
        │
        ▼
conversion + snapshot API
        │
        ├── conversion UI
        │
        ├── catalogue-backed primary-currency preference
        └── export / delete FX records
                  │
                  ▼
            e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Add the currency catalogue and cited minor-unit exponents
- [x] Task 2: Add integer rate ratios, inverse lookup, and dated rate selection
- [x] Task 3: Add integer conversion and immutable snapshot values
- [x] Task 4: Add FX migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Catalogue includes 0-decimal and 3-decimal currencies
- [x] Conversion tests use integer ratios and fail on missing rates
- [x] FX migrations apply on PostgreSQL and create no ledger tables
- [x] Review with human before HTTP and UI work

### Phase 2: Rate book

- [x] Task 5: Add gated rate-history API
- [ ] Task 6: Add rate-book UI in the signed-in shell

### Checkpoint: Rate book

- [ ] Unauthenticated and password-only sessions cannot read or write rates
- [ ] An enrolled user can add a manual rate and see append-only history
- [ ] Signed-in shell still has no fake figures; ledger stays unavailable

### Phase 3: Conversion and identity integration

- [ ] Task 7: Add conversion and snapshot API
- [ ] Task 8: Add conversion UI
- [ ] Task 9: Restrict primary-currency preference to catalogue codes
- [ ] Task 10: Include FX records in export and deletion

### Checkpoint: Conversion

- [ ] Conversion keeps original amount, converted amount, ratio, source, and date
- [ ] Inverse lookup and user override both work
- [ ] Preference, export, and deletion honour the catalogue and owner’s FX records

### Phase 4: Verification, docs, review

- [ ] Task 11: Add FX e2e coverage and keep later modules unavailable
- [ ] Task 12: Update FX docs, security model, privacy draft, and checklist
- [ ] Task 13: Review FX against the spec

### Checkpoint: Complete

- [ ] Spec success criteria 1–15 are met
- [ ] No ledger, CBSL scrape, paid FX feed, household, or sample rates were added
- [ ] Ready for review

## Parallelization Opportunities

- Tasks 2 and 3 are sequential after Task 1.
- Task 4 can start after Task 1 if catalogue codes are already named.
- Task 6 depends on Task 5. Task 8 depends on Task 7.
- Task 9 can proceed after Task 1 and Task 4.
- Task 12 can start after runtime behaviour exists.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| ISO or CLDR minor-unit data is copied without a dated source | High | Recheck the official list at implementation; record retrieval date; do not invent exponents |
| Rate parsing or conversion uses IEEE-754 floats | High | Parse decimal strings to integers; add a test that fails if conversion goes through `Number` division of the stored rate |
| Inverse lookup or date fallback invents a rate | High | Fail closed; only invert an existing opposite pair; never substitute today’s rate for a missing date |
| FX rows leak across users or skip TOTP | High | Reuse `requireEnrolledSession`; filter every query by owner user id |
| Account deletion leaves FX rows behind | High | `ON DELETE CASCADE` from `"user"`; deletion test covers rates and snapshots |
| Preference currency stays a free-text ISO regex | Medium | After catalogue seed, reject codes that are not in the catalogue |
| Playwright e2e lacks a real identity and FX database | Medium | Reuse the identity e2e Postgres path before claiming rate entry and conversion |
| Scope creep into ledger posting or CBSL ingestion | High | FX only; later modules stay unavailable; A5 remains CONDITIONAL |

## Open Questions

None blocking. Spec assumptions were accepted on 2026-12-23.
