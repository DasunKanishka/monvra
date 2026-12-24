# Implementation Plan: planning — V1

Source spec: `spec/SPEC-planning.md`

## Overview

Add owner-scoped planning on top of the ledger and budgeting: user-entered recurring bills, unpaid/paid/skipped occurrences, savings goals with linked posted contributions, loan schedules with remaining principal, a 12-month cash-flow projection that stays distinct from posted balances, in-app due reminders, and full safe-to-spend that subtracts uncovered commitments without posting journals. Dogfood on local/Docker PostgreSQL. Do not detect subscriptions from history, auto-post due bills, send email, run Monte Carlo, or open reports.

## Architecture Decisions

These follow the approved planning spec, the data model, ADR-003, and ADR-004.

- Domain owns recurrence dates, occurrence status, goal progress, integer loan amortisation, cash-flow projection, reminder windows, planning FX conversion, and full safe-to-spend. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Planning records belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- A new workspace starts with no bills, goals, loans, or forecast assumptions. Migrations insert no sample schedules.
- Money stays integer minor units. Planning figures use one planning currency, defaulting to the user's primary-currency preference. Posted amounts convert only with the FX snapshot stored on the journal. A missing snapshot fails closed for that amount.
- V1 recurrence is weekly, monthly, or yearly. Monthly due dates that fall past the last day of a short month clamp to that last day. Yearly 29 February clamps to 28 February in a non-leap year. Dates are calendar dates in the user's timezone, default Asia/Colombo.
- Creating a bill generates unpaid occurrences from the next due date through the 12-month cash-flow horizon. An occurrence stays unpaid until the user links a posted, non-reversed transaction or marks it skipped. Linking writes no journal. A reversed linked row returns the occurrence to unpaid.
- Paying a bill, funding a goal, or paying a loan is an ordinary ledger post or a link to an already posted row. Transfers and credit-card payments are not bill payments unless the user explicitly links that posted row.
- Savings-goal progress is the sum of linked posted contributions. Reserving a planned contribution does not move bank money.
- A V1 loan uses a monthly payment cadence. The stored rate is an annual integer ratio. Each payment period uses that annual rate divided by 12, with integer minor-unit rounding and any leftover remainder on the final payment. Changing a loan rate after payments exist stays ask-first and is out of this build. Snowball, avalanche, and extra-payment planners stay deferred.
- Cash-flow covers up to 12 months from today. It starts from current derived cash and bank balances, then applies unpaid scheduled items. Credit-card liability is shown separately and is not spendable cash. Actual posted balances and projected balances stay distinct. A what-if change is a request-time projection override and does not persist into posted books.
- Full safe-to-spend extends the budgeting figure. The default horizon is the current open budget period, or the current calendar month when no period is open. A commitment already covered by a linked envelope's reserved available amount is not subtracted twice; only the uncovered remainder is subtracted. Budgeting's current `safeToSpend` stays until the planning read replaces the pending placeholder with this calculation.
- Reminders are in-app only: due within 7 days, and overdue unpaid occurrences. Email and push stay out.
- Planning schema lands through Monvra migration `0009_planning` for PostgreSQL and D1. Existing migrate tests that inspect pre-planning SQL keep forbidding sample inserts.
- Planning endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403. When auth is not configured, every planning route still stubs 401 rather than 404.
- Account export includes this user's bills, occurrences, goals, contributions, loans, and loan payments. Password-confirmed deletion removes them.
- The signed-in shell opens Planning. Reports stay unavailable. Investments and business stay unopened.
- Routine logs redact payees, notes, balances, bill names, goal names, and loan names.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
recurrence and occurrence domain
        │
        ├── goal progress
        ├── loan amortisation
        ├── cash-flow projection
        ├── full safe-to-spend
        └── reminder windows and planning FX
                │
                ▼
        planning migrations
                │
                ▼
        bill, occurrence, skip, and link API
                │
                ├── savings goal API
                ├── loan schedule and payment API
                ├── cash-flow, reminders, and full safe-to-spend reads
                └── export and deletion
                        │
                        ├── planning UI: bills and reminders
                        └── goals, loans, cash-flow, and full safe-to-spend UI
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Add recurrence dates and unpaid occurrence rules
- [x] Task 2: Derive savings-goal progress from linked posted contributions
- [x] Task 3: Generate integer loan amortisation schedules
- [x] Task 4: Project 12-month cash-flow from derived cash and bank balances
- [x] Task 5: Compute full safe-to-spend without double-counting envelope reserves
- [x] Task 6: Classify in-app reminders and convert planning figures with FX snapshots
- [x] Task 7: Add planning migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Occurrences, goals, loans, and projections use integer minor units and imply no journal
- [x] Cash-flow keeps posted and projected balances distinct and excludes card liability from spendable cash
- [x] Full safe-to-spend does not double-count a linked envelope reserve; planning migrations insert no sample schedules
- [x] Review with human before HTTP and UI work

### Phase 2: Planning API

- [x] Task 8: Add gated bill routes that create, skip, and link without posting journals
- [x] Task 9: Add gated savings-goal routes and linked contribution progress
- [x] Task 10: Add gated loan routes, generated schedules, and linked payments
- [x] Task 11: Read cash-flow, in-app reminders, and full safe-to-spend
- [x] Task 12: Include planning records in export and deletion

### Checkpoint: Commitments and derived figures

- [x] Creating, skipping, linking, or projecting a commitment leaves derived account balances unchanged
- [x] An occurrence stays unpaid until linked or skipped, and a reversed linked row returns it to unpaid
- [x] Cash-flow, reminders, and full safe-to-spend read owner-scoped planning rows

### Phase 3: UI

- [x] Task 13: Add the signed-in planning surface for bills and reminders
- [x] Task 14: Add goals, loans, cash-flow, and full safe-to-spend surfaces

### Checkpoint: Surfaces

- [x] Empty books show an honest empty planning state
- [x] Reports remain unavailable
- [x] Due and overdue reminders appear in-app

### Phase 4: Verification and docs

- [x] Task 15: Add planning e2e coverage and keep reports unavailable
- [x] Task 16: Update planning docs, security model, privacy draft, and checklist
- [x] Task 17: Review planning against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–16 are met
- [x] No history detection, auto-post, email, Monte Carlo, reports, or paid service were added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 through 6 can proceed after Task 1 if they do not share one source file.
- Task 7 can start after Task 1 if table names are already chosen.
- Tasks 9 and 10 depend on Task 7 and Task 8's enrolled-session route pattern. They can proceed in parallel after that pattern exists if they do not edit the same files.
- Task 13 depends on Tasks 8 and 11. Task 14 depends on Tasks 9, 10, 11, and 13.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A due bill writes a journal or changes a bank balance | High | Domain and API tests assert derived balances stay unchanged after create, skip, link, and project |
| Linking counts a reversed row as paid | High | Occurrence tests return a reversed linked row to unpaid |
| Cash-flow mixes projected balances into posted balances or treats card liability as cash | High | Projection tests keep actual and projected columns distinct and list card liability separately |
| Full safe-to-spend subtracts a linked envelope reserve and the same bill twice | High | Domain function subtracts only the uncovered remainder; tests fail if the same amount is taken twice |
| Loan amortisation uses floating-point interest | High | Integer minor units and integer ratio; remainder lands on the last payment |
| Foreign posted amount uses today's rate or 1:1 | High | Convert only with the journal snapshot; missing snapshot stays unconverted and visible |
| Sample bills, goals, or loans appear in an empty workspace | Medium | Migrations insert no sample rows; empty-state tests and e2e cover a new workspace |
| Unauthenticated planning routes return 404 | Medium | Unauthenticated stubs return 401 for every planning path, matching the budgeting fail-closed pattern |
| Monthly due dates overflow a short month | Medium | Domain recurrence clamps to the last valid calendar day in Asia/Colombo |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: monthly loan payments, annual integer-ratio rate applied as rate/12 per payment, month-end clamping, request-time what-if overrides, and C3 deferred. Correct the loan-rate or cadence assumption now if it is wrong.
