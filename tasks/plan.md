# Implementation Plan: reporting — V1

Source spec: `spec/SPEC-reporting.md`

## Overview

Add owner-scoped derived reports on top of ledger, budgeting, planning, investments, and business: date, account, category, and tag filters; income, expense, and net; spend by category; a daily expense heatmap; a prior equal-length range comparison; budget versus actual; posted cash beside the planning projection; investment allocation and TWR or MWR; and business P&L. Each chart has a numeric table of the same integer figures. The signed-in user can download the current filtered report as CSV and JSON. A report reads posted and already-computed figures. It writes no journal and changes no derived balance. Dogfood on local/Docker PostgreSQL. Do not add PDF or XLSX, a charting library, merchant filters, saved report definitions, household reports, or sample charts.

## Architecture Decisions

These follow the approved reporting spec, the data model, ADR-003, and ADR-004.

- Domain owns report inclusion, filters, default month, prior equal-length range, heatmap dates, integer comparison, and fail-closed conversion. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Report queries belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- V1 stores no report snapshot table and no saved report definitions. Migrations insert no sample report rows. Account export needs no new reporting table because reports are derived.
- Money stays integer minor units. Allocation shares use integer basis points. Converted reporting amounts use the user's `primaryCurrency` and the FX snapshot stored on the journal. A missing snapshot lists that amount as unconverted and omits it from converted totals. Historical reports use the stored snapshot. They do not revalue with today's rate.
- Income and expense reports include `income`, `expense`, and `refund`. Refunds reduce expense. They omit `transfer`, `card_payment`, `opening_balance`, reversed rows, and rows where `excludedFromReport` is true. Split lines count in their own categories. Uncategorised posted spend is listed in a separate Uncategorised bucket.
- Journal `date` is already a date-only value. Reports treat that date as the posted day. The default range is the current calendar month in the user's timezone, default `Asia/Colombo`. Heatmap cells cover every inclusive date in the selected range, including zero-spend days, and each cell exposes its integer amount as text.
- The prior comparison range is the immediately preceding inclusive range of equal day length. For a current range `fromOn` to `toOn` of `N` days, the previous range ends the day before `fromOn` and starts `N` days earlier. Comparison uses integer minor units only: current, previous, and delta.
- Filters are an inclusive date range plus optional financial account, posting category, and tag. A named category filter keeps that category's lines. Uncategorised spend stays in its own bucket when no category filter is set. Merchant filters stay out because reporting does not depend on intelligence.
- Budget, planning, investment, and business report kinds reuse the figures those modules already compute: budget period allocated, spent, and remaining; posted cash and bank beside `planning` cash-flow; investment `allocateHoldings` and stored-price TWR or MWR; and `businessProfitAndLoss`. A missing source figure leaves that report unavailable. Posted cash stays distinct from projected cash, investment market value, and business P&L.
- Charts and the heatmap are semantic HTML or SVG drawn from the integer series already returned by the report. Colour is not the only encoding. V1 adds no charting library. The browser does not load a user's full history to draw a chart.
- Downloadable reports are CSV and JSON of the current filtered report. Generated files are not kept after the download completes. PDF and XLSX stay unclaimed. Report downloads do not replace the existing posted-transaction CSV and JSON downloads from `import-export`.
- Reporting endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403. When auth is not configured, every reporting route still stubs 401 rather than 404.
- The signed-in shell opens Reports. Household stays unopened and is listed as unavailable. Intelligence remains available. Generative answers stay unavailable.
- Routine logs redact payees, raw descriptions, notes, balances, category names, and report totals. Extend the existing log redaction keys for those fields.
- Existing e2e and shell tests that currently assert `Reports — unavailable` change to the open Reports surface. Household stays unopened.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0.

## Dependency Graph

```
inclusion and filter rules
        │
        ├── heatmap dates, default month, prior range, integer comparison
        └── fail-closed snapshot conversion
                │
                ▼
        filtered income, expense, category, heatmap, and comparison reads
                │
                ├── budget, cash, investment, and business report kinds
                ├── CSV and JSON downloads
                └── unauthenticated stubs and log redaction
                        │
                        ├── Reports UI: filters, totals, empty state
                        └── charts, heatmap, module reports, downloads
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain

- [x] Task 1: Include eligible rows in income and expense reports
- [x] Task 2: Filter posted rows and list uncategorised spend
- [x] Task 3: Bucket heatmap dates and compare equal-length ranges
- [x] Task 4: Convert reporting amounts fail-closed from the stored snapshot

### Checkpoint: Domain

- [x] Inclusion, filters, heatmap dates, comparison, and conversion use integer units
- [x] A missing FX snapshot leaves that amount unconverted
- [x] Domain reporting stays free of host imports
- [x] Review with human before HTTP and UI work

### Phase 2: Reporting API

- [x] Task 5: Read filtered income, expense, category, heatmap, and comparison reports
- [x] Task 6: Read budget, cash, investment, and business report kinds
- [x] Task 7: Download the current filtered report as CSV and JSON
- [x] Task 8: Fail closed unauthenticated reporting routes and redact report logs

### Checkpoint: Derived figures

- [x] A filtered LKR report matches posted books and leaves balances unchanged
- [x] Another user cannot read these figures
- [x] Budget, planning, investment, and business kinds reuse those modules' figures
- [x] Unauthenticated reporting requests return 401

### Phase 3: UI

- [x] Task 9: Open Reports with filters, default month, and an honest empty state
- [x] Task 10: Show the category chart, heatmap, and comparison with numeric tables
- [x] Task 11: Show budget, cash, investment, and business reports and downloads

### Checkpoint: Surfaces

- [x] Empty books show an honest empty reports state
- [x] Every chart has a numeric table
- [x] Household remains unavailable

### Phase 4: Verification and docs

- [x] Task 12: Add reporting e2e coverage and keep household unopened
- [x] Task 13: Update reporting docs, security model, privacy draft, and checklist
- [x] Task 14: Review reporting against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–12 are met
- [x] No PDF, XLSX, charting library, merchant filter, saved report definition, household report, sample chart, or paid service was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 through 4 can proceed after Task 1 if they do not share one source file.
- Task 5 depends on Tasks 1 through 4. Task 6 depends on Task 5's enrolled-session route pattern. Task 7 depends on Task 5. Task 8 can land with Task 5 if stubs and redaction stay in the same files as the first routes.
- Task 9 depends on Task 5. Task 10 depends on Tasks 5 and 9. Task 11 depends on Tasks 6, 7, and 9.
- Do not parallelize route-mount changes in `apps/api/src/app.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A report writes a journal or changes a derived balance | High | API tests read balances before and after a report and download |
| Transfers, card payments, or reversed rows enter income or expense | High | Domain inclusion tests omit those kinds and reversed rows |
| A missing FX snapshot is invented at 1:1 or today's rate | High | Conversion tests list the amount as unconverted and omit it from converted totals |
| Budget remaining is recomputed with report inclusion instead of budget figures | High | Budget report tests reuse period allocated, spent, and remaining |
| Projected cash is shown as posted cash | High | Cash report tests keep posted cash and bank beside the planning projection |
| Empty books show sample charts | Medium | Empty-state tests and e2e cover a new workspace |
| Unauthenticated reporting routes return 404 | Medium | Unauthenticated stubs return 401 for every reporting path |
| Existing e2e still expect Reports unavailable after the shell opens Reports | Medium | Task 12 updates those assertions and keeps household unopened |
| Routine logs include category names or report totals | Medium | Log redaction tests cover category names and report total keys |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: reports are derived and write no journal, filters stay date, account, category, and tag, the default range is the current calendar month in the user's timezone, the prior range is the immediately preceding equal-length range, journal dates are the posted days, heatmap cells include zero-spend days, converted totals use `primaryCurrency` and the journal snapshot, missing snapshots fail closed, budget and other module reports reuse existing figures, charts have numeric tables, downloads stay CSV and JSON, and household stays unavailable. Correct a range, conversion, or reuse rule now if it is wrong.
