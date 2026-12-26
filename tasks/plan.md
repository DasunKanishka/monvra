# Implementation Plan: long-term-planning — V1

Source spec: `spec/SPEC-long-term-planning.md`

## Overview

Add named goal and retirement scenarios on Planning. The API persists scenario inputs and seed, then returns an authorised snapshot. The browser runs 1,000 seeded monthly Monte Carlo paths and shows 10th/50th/90th percentiles plus calculated 10th-percentile suggestions. A save or run writes no journal, changes no remaining principal, rewrites no unpaid schedule row, and does not change cash-flow or safe-to-spend. Existing bills, cash-flow, goals, loans, payoff, investments, and FX stay unchanged. Dogfood on local/Docker PostgreSQL. Do not run Monte Carlo on the Worker, invent FX or market returns, scrape CSE or CBSL, add generative answers, or implement report downloads.

## Architecture Decisions

These follow the approved long-term-planning spec, planning, ledger, fx, investments, household, loan-payoff, ADR-003, ADR-004, and ADR-006.

- Domain owns scenario validation, pot assembly, 12-month posted averages, stored-FX conversion checks, inflation, scheduled debt payments, seeded monthly paths, percentiles, historical return and volatility fill, goal and retirement success, and 10th-percentile suggestions. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- The starting pot is derived cash and bank balances plus valued holdings. Settlement cash already in a linked cash or bank account is not added again. Card liability is not subtracted. Unvalued holdings are listed and omitted. D1 assets stay out.
- Posted income and spending use the last 12 complete calendar months in the user's timezone, default Asia/Colombo. The current incomplete month stays out. Fewer than 3 complete months fails closed until overrides exist. Transfers, card payments, opening balances, reversed rows, and `excludedFromReport` rows stay out.
- Mixed currencies convert with stored rates. Posted cash uses the journal FX snapshot. Current foreign cash, bank, and holdings use the latest user-entered FX rate on or before the run date. A missing rate fails the run closed.
- Expected return, volatility, and inflation are required integer basis points. Historical fill may supply return and volatility from stored prices and is labelled past performance. Inflation stays user-entered. One return and volatility apply to the whole pot. Income, spending, and a goal target inflate yearly. Debt payments follow stored schedules and card terms and do not inflate. Omitted retirement income is zero.
- Outstanding loans and cards reduce the path as scheduled payments. Remaining principal is not also subtracted from the starting pot. Missing card terms fail closed.
- A goal succeeds on a percentile when the target-date pot meets the inflated target. A retirement scenario requires a plan-until date and succeeds when the pot stays at or above zero through that date. An end date more than 50 years from today fails closed.
- Monte Carlo uses 1,000 monthly paths and a stored integer seed. The same seed and inputs reproduce the same percentiles. Money stays integer minor units. A documented seeded generator may use a numeric shock internally; no float money is persisted.
- The API stores `long_term_scenario` inputs and seed. Path results are derived. Additive routes: `GET` and `POST /api/planning/scenarios`, `PUT /api/planning/scenarios/:id`, and `GET /api/planning/scenarios/:id/snapshot`. Existing planning and payoff routes stay on their current paths.
- The Worker does not run the 1,000 paths. The snapshot is already converted into integer run-currency figures so the browser can simulate without inventing FX.
- Scenario routes reuse enrolled-session and workspace gates. A viewer can read scenarios and snapshots. Saving requires a write role. A missing workspace header uses the personal workspace.
- Account export includes scenarios. Password-confirmed deletion removes them. Household deletion includes the scenario table. PostgreSQL and D1 SQL exist. No sample rows are inserted.
- Logs never contain scenario names, balances, holdings, rates, or simulation payloads.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Report downloads, generative answers, and hardening stay later.

## Dependency Graph

```
scenario validation, pot, 12-month averages, stored FX
        │
        ├── inflation, debt payments, 50-year cap
        ├── seeded monthly paths and percentiles
        └── historical fill, success rules, 10th-percentile suggestions
                │
                ▼
        scenario tables
                │
                ├── persist scenarios
                ├── return run snapshot without writing books
                ├── auth, workspace, viewer, export, deletion
                └── Planning UI: forms, browser Monte Carlo, percentiles, suggestions
                        │
                        ▼
                e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain

- [x] Task 1: Validate scenarios, assemble the pot, and average posted cash-flow
- [x] Task 2: Run seeded monthly paths and report percentiles
- [x] Task 3: Fill historical assumptions, score success, and suggest 10th-percentile gaps

### Checkpoint: Domain

- [x] A synthetic LKR pot with a stored seed produces reproducible 10th/50th/90th paths
- [x] Missing FX, missing assumptions, missing card terms, thin history without overrides, or an end date beyond 50 years fail closed
- [x] Domain long-term helpers stay free of host imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and API

- [x] Task 4: Add long-term scenario tables
- [x] Task 5: Persist named scenarios
- [x] Task 6: Return a run snapshot without writing books
- [x] Task 7: Keep scenarios behind session, workspace, export, and write-role gates

### Checkpoint: API

- [x] A snapshot does not change balances, remaining principal, cash-flow, or safe-to-spend
- [x] Scenario inputs and seed persist
- [x] Missing FX fails closed
- [x] Unauthenticated scenario routes return 401

### Phase 3: UI

- [x] Task 8: Offer scenarios, browser Monte Carlo, percentiles, and suggestions on Planning

### Checkpoint: Surfaces

- [x] Existing cash-flow, goals, loans, and payoff still work
- [x] Keyboard can save and run a scenario
- [x] Empty books stay empty until the user saves a real scenario

### Phase 4: Verification and docs

- [x] Task 9: Add long-term-planning e2e coverage
- [x] Task 10: Update long-term docs, security model, privacy draft, and checklist
- [x] Task 11: Review long-term-planning against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–17 are met
- [x] No Worker Monte Carlo, invented FX or returns, market scrape, generative answers, sample scenarios, floating-point money, or report downloads were added
- [x] Ready for review

## Parallelization Opportunities

- Task 2 depends on Task 1. Task 3 depends on Tasks 1 and 2.
- Task 4 depends on Tasks 1–3. Task 5 depends on Task 4. Task 6 depends on Tasks 4 and 5. Task 7 can land with Task 5 and Task 6 if the existing planning gates stay in place.
- Task 8 depends on Task 6 and Task 5.
- Do not parallelize scenario snapshot loading with payoff or cash-flow changes in `apps/api/src/planning.ts`.
- Do not parallelize scenario-table registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A run writes a journal or changes cash-flow | High | Snapshot and save write no posting; tests assert balances, remaining principal, cash-flow, and safe-to-spend after a run |
| Monte Carlo runs on the Worker and exceeds Free CPU | High | API returns a snapshot only; browser runs the 1,000 paths |
| Missing FX or prices are invented | High | Fail closed; unvalued holdings stay listed and omitted |
| Historical fill is shown as a forecast or advice | High | Label past performance; suggestions stay calculated; no advisor copy |
| Settlement cash is counted twice | Medium | Pot adds valued holdings market value only, not settlement cash again |
| Debt is counted twice by subtracting remaining principal and later payments | Medium | Scheduled payments only; tests pin the starting pot |
| Two runs with the same seed diverge | Medium | Domain tests rerun the same seed and compare percentiles |
| A viewer saves a scenario in a household | High | Saves use the existing write-role gate |
| Scenario names or balances leak into routine logs | Medium | Audit saves with ids only; log-redaction tests cover scenario name and pot |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: domain simulates an already-converted snapshot, the API loads and persists scenarios, the browser runs Monte Carlo, historical fill is optional and labelled, suggestions target the 10th percentile, and existing planning routes stay unchanged. Correct a route, pot, or fail-closed rule now if it is wrong.
