# Implementation Plan: budgeting — V1

Source spec: `spec/SPEC-budgeting.md`

## Overview

Add owner-scoped envelopes on top of the ledger: budget periods, category-mapped envelopes, integer allocations and transfers that do not post journals, spent and remaining derived from posted rows, rollover, tags, watchlists, in-app alerts, and a bounded safe-to-spend figure. Dogfood on local/Docker PostgreSQL. Do not invent sample budgets, subtract unpaid bills, or open reports.

## Architecture Decisions

These follow the approved budgeting spec, the data model, ADR-003, and ADR-004.

- Domain owns period bounds, envelope available amounts, spent and income derivation, FX conversion of budget figures, rollover, tag and watchlist matching, and safe-to-spend terms. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Budget records belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- A budget period has one currency, defaulting to the user's primary-currency preference. Periods for one user do not overlap. Monthly periods use the user's timezone, default Asia/Colombo. Custom inclusive start and end dates are allowed.
- An envelope may map to one expense posting category. A mapped envelope is that category's period limit. Unmapped envelopes are allowed. Income categories are not budgeted.
- Allocating, transferring, or rolling envelope amounts writes no journal and does not change a derived account balance.
- Spent for a mapped envelope is posted, non-reversed expense in that category during the period, minus refunds, using split lines when present. Transfers, card payments, and `excludedFromBudget` rows are omitted. Uncategorised expense is shown separately and still reduces available funds.
- Foreign-currency posted amounts convert into the budget currency only with the FX snapshot stored on the journal. A missing snapshot leaves the amount unconverted and visible. The app does not invent 1:1 or today's rate.
- Funds available to allocate equal posted, non-excluded income in the period, converted into the budget currency, minus allocations. The app does not invent income.
- Rollover is per envelope: `none`, `positive`, or `positive_and_negative`. Default is `none`. Closing a period stores rollover for the next period. A closed period stays reconstructable.
- V1 safe-to-spend lists every term and does not subtract bills, loans, or savings goals. The UI states that those commitments wait for `planning`.
- Tags are many-to-many with posted transactions. Watchlists filter by tag, category, or raw payee. Optional tag or watchlist period amounts can raise an in-app alert. Email alerts stay out.
- The signed-in transaction surface can set `excludedFromBudget`. The ledger flag already exists.
- Budget schema lands through Monvra migration `0008_budgeting` for PostgreSQL and D1. Existing migrate tests that inspect pre-budget SQL keep forbidding sample inserts.
- Budget endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403.
- Account export includes budget periods, envelopes, allocations, transfers, tags, and watchlists. Password-confirmed deletion removes those rows.
- The signed-in shell opens Budgets. Reports stay unavailable.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
period, envelope, allocation domain
        │
        ├── spent and income from posted rows
        ├── FX conversion of budget figures
        ├── rollover and safe-to-spend
        └── tag and watchlist matching
                │
                ▼
        budgeting migrations
                │
                ▼
        period and envelope API
                │
                ├── allocate and transfer
                ├── spent, remaining, available, unconverted
                ├── close period and rollover
                ├── tags, watchlists, excluded-from-budget
                └── export and deletion
                        │
                        ├── budget UI
                        └── tags, watchlists, excluded toggle
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Add period bounds, envelope available amounts, and allocation math
- [x] Task 2: Derive spent and income from posted ledger activity
- [x] Task 3: Convert budget figures with stored FX snapshots
- [x] Task 4: Apply rollover modes and compute safe-to-spend terms
- [x] Task 5: Match tags and watchlists
- [x] Task 6: Add budgeting migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Allocations keep integer minor units and do not imply a journal
- [x] Spent omits transfers, card payments, reversed rows, and excluded rows
- [x] Missing FX snapshots fail closed; budget migrations insert no sample budgets
- [ ] Review with human before HTTP and UI work

### Phase 2: Budget API

- [x] Task 7: Add gated period and envelope routes that do not change balances
- [x] Task 8: Allocate and transfer envelope amounts without posting journals
- [x] Task 9: Read spent, remaining, available-to-allocate, and unconverted amounts
- [x] Task 10: Close a period and carry rollover into the next period
- [x] Task 11: Add tags, watchlists, excluded-from-budget, and in-app alerts
- [x] Task 12: Include budget records in export and deletion

### Checkpoint: Allocations and derived figures

- [x] Allocate and transfer leave derived account balances unchanged
- [x] Spent and remaining follow posted ledger rows
- [x] Closing a period stores reconstructable rollover

### Phase 3: UI

- [x] Task 13: Add the signed-in budget surface
- [x] Task 14: Add tag, watchlist, and excluded-from-budget controls

### Checkpoint: Surfaces

- [x] Empty books show an honest empty budget state
- [x] Reports remain unavailable
- [x] Overspend and watchlist breaches show in-app alerts

### Phase 4: Verification and docs

- [x] Task 15: Add budget e2e coverage and keep reports unavailable
- [x] Task 16: Update budgeting docs, security model, privacy draft, and checklist
- [x] Task 17: Review budgeting against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–15 are met
- [x] No sample budgets, planning commitments, reports, or paid service were added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 through 5 can proceed after Task 1 if they do not share one source file.
- Task 6 can start after Task 1 if table names are already chosen.
- Task 13 depends on Tasks 7–11. Task 14 can start after Task 11.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Allocation writes a journal or changes a bank balance | High | Domain and API tests assert derived balances stay unchanged after allocate and transfer |
| Spent counts transfers or reversed rows | High | Spent derivation tests cover transfer, card payment, refund, reverse, split, and `excludedFromBudget` |
| Foreign spend uses today's rate or 1:1 | High | Convert only with the journal snapshot; missing snapshot stays unconverted and visible |
| Closed period is rewritten when the next period opens | High | Store period rows and rollover; reconstruction tests read the closed period after the next opens |
| Safe-to-spend double-counts reserved envelope money | High | Domain function lists every term; tests fail if a posted expense is subtracted twice |
| Overlapping periods mix spent figures | Medium | Reject a new period that overlaps an existing owner period |
| Sample envelopes appear in an empty workspace | Medium | Migrations insert no sample rows; empty-state tests and e2e cover a new workspace |

## Open Questions

None blocking. The approved spec already settled budget currency, unified envelopes, rollover default, bounded safe-to-spend, and in-app tags and alerts.
