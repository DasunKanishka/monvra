# Implementation Plan: loan-payoff — V1

Source spec: `spec/SPEC-loan-payoff.md`

## Overview

Add snowball and avalanche payoff planners for outstanding planning loans and outstanding credit cards. The user stores card APR, minimum payment, and next due date, enters a monthly extra on Planning, and reads both strategies on demand. A planner run writes no journal, changes no remaining principal, rewrites no unpaid schedule row, and does not change cash-flow or safe-to-spend. Existing loan create and payment link stay unchanged. Dogfood on local/Docker PostgreSQL. Do not rewrite stored schedules, record extra posted payments, convert mixed currencies, invent card terms, add sample debts, or implement long-term planning.

## Architecture Decisions

These follow the approved loan-payoff spec, the planning and ledger contracts, household workspace access, ADR-003, and ADR-004.

- Domain owns snowball and avalanche simulation, calendar due-date walk, extra and rollover, integer monthly interest, leftover last payment, and fail-closed checks. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Outstanding debts are non-archived planning loans with remaining principal greater than zero, plus non-archived credit cards whose derived posted liability is greater than zero. Paid-off loans, zero-balance cards, archived loans, and archived cards stay out. A loan and a card stay separate even when names match.
- A card remaining principal is the current derived posted liability. Card APR, minimum payment, and next due date come from stored workspace terms. Missing terms fail the run closed. A minimum or loan payment that does not cover that period's interest fails closed.
- One run uses one currency, defaulting to the signed-in user's primary-currency preference. Any included outstanding debt in another currency fails the run closed. The planner does not convert currencies.
- Simulation honours calendar due dates. A loan's next due date is the earliest unpaid schedule row. A card's next due date is the stored due date, then monthly `nextDueDate`. An overdue next due date is treated as today in the user's timezone, default Asia/Colombo. After a linked loan payment, simulated amounts start from current remaining principal. Unpaid due dates still come from the stored calendar.
- On each due date, that debt pays its scheduled loan payment or card minimum. The current target also receives the monthly extra plus rolled payments from debts already paid off in this run. Interest uses the existing monthly integer model: remaining principal times rate numerator, divided by rate denominator times 12, rounded half away from zero.
- Snowball orders by remaining principal ascending. Avalanche orders by interest rate descending. Ties break by the other strategy's key, then name, then id. A payment is capped at the amount that clears remaining principal plus that period's interest.
- Payoff is on demand. Additive routes: `GET /api/planning/payoff` with an extra-amount query, and `PUT /api/planning/payoff/cards/:accountId` to save card terms. Existing planning bill, occurrence, goal, loan, cash-flow, reminder, safe-to-spend, and recurrence routes stay on their current paths.
- GET recomputes both strategies from current remaining principals, stored loan rates and payments, stored card terms, and unpaid due dates. Plans are not stored. Extra amount and chosen strategy are not stored.
- Card terms persist in `card_payoff_term`. Terms use the card's own currency. PostgreSQL and D1 SQL exist. No sample rows are inserted.
- Payoff reuses enrolled-session and workspace gates. A viewer can GET a plan and stored card terms. Saving terms requires a write role. A missing workspace header uses the personal workspace.
- Account export includes card payoff terms. Password-confirmed deletion removes them. Household deletion includes the card-term table.
- Money stays integer minor units. Logs never contain loan names, card names, balances, rates, or payoff payloads.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Later modules stay later.

## Dependency Graph

```
integer interest, calendar walk, extra on target due date
        │
        ├── snowball and avalanche order
        ├── rollover after a finished debt
        └── fail closed: mixed currency, missing card terms, interest not covered
                │
                ▼
        card payoff term tables
                │
                ├── GET both strategies without writing books
                ├── persist card terms
                ├── auth, workspace, and viewer gates
                └── Planning UI: card terms, extra amount, both strategies
                        │
                        ▼
                e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain

- [x] Task 1: Simulate calendar payoff with integer interest and extra
- [x] Task 2: Order snowball and avalanche, roll payments, and fail closed

### Checkpoint: Domain

- [x] Two LKR debts with an extra payment produce a payoff date and interest total
- [x] Mixed currencies, missing card terms, or a payment that does not cover interest fail closed
- [x] Domain payoff helpers stay free of host imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and API

- [ ] Task 3: Add card payoff term tables
- [ ] Task 4: Return both strategies without writing books
- [ ] Task 5: Persist card payoff terms
- [ ] Task 6: Keep payoff behind session, workspace, and write-role gates

### Checkpoint: API

- [ ] A planner run does not change remaining principal or derived balances
- [ ] Card terms persist
- [ ] Mixed-currency debts fail closed
- [ ] Unauthenticated payoff returns 401

### Phase 3: UI

- [ ] Task 7: Offer card terms, extra amount, and both strategies on Planning

### Checkpoint: Surfaces

- [ ] Existing loan create and payment link still work
- [ ] Keyboard can save card terms and run the planner
- [ ] Empty books stay empty until the user creates a real loan or posts a real card balance

### Phase 4: Verification and docs

- [ ] Task 8: Add loan-payoff e2e coverage
- [ ] Task 9: Update payoff docs, security model, privacy draft, and checklist
- [ ] Task 10: Review loan-payoff against the spec

### Checkpoint: Complete

- [ ] Spec success criteria 1–14 are met
- [ ] No rewritten schedules, extra posted-payment path, mixed-currency conversion, invented card terms, sample debts, floating-point money, or amortisation library was added
- [ ] Ready for review

## Parallelization Opportunities

- Task 2 depends on Task 1.
- Task 3 depends on Tasks 1 and 2. Task 4 depends on Task 3. Task 5 depends on Task 3. Task 6 can land with Task 4 if the existing planning gates stay in place.
- Task 7 depends on Task 4 and Task 5.
- Do not parallelize loan create and payoff loading in `apps/api/src/planning.ts`.
- Do not parallelize card-term registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A planner run rewrites remaining principal or unpaid schedule rows | High | GET writes no loan or card balance; tests assert remaining principal, unpaid rows, cash-flow, and safe-to-spend after a run |
| A card is planned with an invented APR or minimum | High | Missing terms fail closed; no 0% default |
| Mixed-currency debts are converted with an invented rate | High | One currency per run; mixed outstanding debts fail closed |
| Extra or rollover lands on the wrong date | Medium | Extra and rolled payments apply on the current target's due date; unit tests pin that date |
| Stale unpaid principal portions disagree with remaining principal after a link | Medium | Simulate from current remaining principal; keep unpaid due dates from the stored calendar |
| A viewer saves card terms in a household | High | Term saves use the existing write-role gate |
| Existing loan create or payment link breaks after payoff routes land | Medium | Planning loan tests keep their current request shapes |
| Card names, rates, or balances leak into routine logs | Medium | Audit term saves with ids only; log-redaction tests cover card name and rate |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: domain simulates already-loaded debts, the API loads loans, unpaid due dates, card balances, and stored terms, payoff uses additive planning routes, card terms persist, extra is a query input, calendar due dates are honoured, and existing loan routes stay unchanged. Correct a route, due-date, or fail-closed rule now if it is wrong.
