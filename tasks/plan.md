# Implementation Plan: business — V1

Source spec: `spec/SPEC-business.md`

## Overview

Add owner-scoped side-hustle books on top of the ledger: business profiles, dedicated linked cash or bank accounts, clients, cash-basis invoices, mileage logs, numeric P&L, and labelled tax estimates. Creating a business, client, invoice, or mileage record writes no journal. An invoice becomes paid only after a matching posted income row is linked. Dogfood on local/Docker PostgreSQL. Do not post accounts receivable, email invoices, draw charts, file tax, or open reports.

## Architecture Decisions

These follow the approved business spec, the data model, ADR-003, and ADR-004.

- Domain owns invoice totals, cash-basis payment matching, integer-metre mileage estimates, business P&L, FX fail-closed conversion, and tax estimates from sourced tables. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Business records belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- A new workspace starts with no businesses, clients, invoices, mileage records, or tax-rate tables. Migrations insert no sample clients or invoices.
- Money stays integer minor units. Distance stays integer metres. Tax rates stay integer basis points. Posted amounts convert only with the journal FX snapshot. A missing snapshot fails closed for that figure.
- Each business links to one or more existing `bank` or `cash` accounts. An account may be linked to only one business. Linking writes no journal. No new `financial_account.kind` is added in V1.
- Business P&L reads posted income and expense on linked accounts only. Transfers stay transfers. Unlinked personal accounts are omitted. Linked account balances still count as real cash in personal planning cash-flow and safe-to-spend. Unpaid invoice totals stay out of those figures.
- Invoice status is `draft`, `sent`, `paid`, or `void`. Draft, sent, and void invoices write no journal. Payment requires a posted, non-reversed income transaction on a linked business account whose amount and currency match the invoice total. A reversed linked row returns the invoice to `sent`. V1 is cash-basis.
- Mileage estimates write no journal. A reimbursement is a posted income row the user links. Unreimbursed mileage does not change balances.
- Tax estimates are labelled and available only when a sourced tax-rate table exists for the requested year of assessment. Missing tables fail closed. 2025/2026 IRD rates are not hardcoded as current.
- Business schema lands through Monvra migration `0011_business` for PostgreSQL and D1. Existing migrate tests that inspect pre-business SQL keep forbidding sample inserts.
- Business endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403. When auth is not configured, every business route still stubs 401 rather than 404.
- Account export includes this user's businesses, account links, clients, invoices, invoice lines, mileage records, and tax-rate tables. Password-confirmed deletion removes them.
- The signed-in shell opens Business. Reports stay unavailable. Intelligence stays unopened.
- Routine logs redact business names, client names, invoice notes, mileage purposes, balances, and notes.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
invoice totals and payment matching
        │
        ├── mileage metres and rate estimate
        ├── business P&L and FX fail-closed conversion
        └── tax estimate from sourced tables
                │
                ▼
        business migrations
                │
                ▼
        business profile and account-link API
                │
                ├── client and invoice API
                ├── payment link and mileage API
                ├── P&L, cash figures, and tax reads
                └── export and deletion
                        │
                        ├── business UI: profile, accounts, clients, invoices
                        └── payment, mileage, P&L, and tax UI
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Total invoice lines and match a cash-basis payment
- [x] Task 2: Store mileage as metres and estimate with an integer rate
- [x] Task 3: Derive business P&L from posted linked-account activity
- [x] Task 4: Estimate tax only from a sourced rate table
- [x] Task 5: Add business migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Invoice totals, payment matching, mileage, P&L, and tax use integer units
- [x] Creating an invoice or mileage record implies no journal
- [x] Business migrations insert no sample clients or invoices
- [x] Review with human before HTTP and UI work

### Phase 2: Business API

- [x] Task 6: Add gated business profile and account-link routes
- [x] Task 7: Add gated client and invoice routes that write no journal
- [x] Task 8: Link invoice payments and mileage reimbursements
- [x] Task 9: Read P&L, cash figures, and tax estimates
- [x] Task 10: Include business records in export and deletion

### Checkpoint: Records and derived figures

- [x] Sending an invoice leaves derived balances unchanged
- [x] A matching posted income link marks the invoice paid without a second journal
- [x] P&L reads owner-scoped posted activity on linked accounts

### Phase 3: UI

- [x] Task 11: Add the signed-in business surface for profiles, accounts, clients, and invoices
- [x] Task 12: Add payment, mileage, P&L, and tax surfaces

### Checkpoint: Surfaces

- [x] Empty books show an honest empty business state
- [x] Reports remain unavailable
- [x] Unpaid invoices do not appear as posted cash

### Phase 4: Verification and docs

- [x] Task 13: Add business e2e coverage and keep reports unavailable
- [x] Task 14: Update business docs, security model, privacy draft, and checklist
- [x] Task 15: Review business against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–15 are met
- [x] No accounts-receivable posting, invoice email, chart, report, household, sample client, or paid service was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 through 4 can proceed after Task 1 if they do not share one source file.
- Task 5 can start after Task 1 if table names are already chosen.
- Tasks 7 and 9 depend on Task 5 and Task 6's enrolled-session route pattern. Task 8 depends on Tasks 1, 6, and 7.
- Task 11 depends on Tasks 6 and 7. Task 12 depends on Tasks 8, 9, and 11.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Sending an invoice posts income or changes a derived balance | High | API tests assert draft, sent, and void invoices leave balances unchanged |
| An invoice is marked paid without a matching posted income row | High | Domain matching requires posted income, same amount and currency, linked business account, and a non-reversed row |
| Business P&L includes unlinked personal accounts or treats transfers as income | High | P&L tests use linked and unlinked accounts and a transfer fixture |
| Unpaid invoice totals are added into posted cash, safe-to-spend, or cash-flow | High | Invoice reads keep receivables separate; existing cash-flow and safe-to-spend tests still ignore unpaid invoices |
| Tax uses hardcoded 2025/2026 IRD rates as current | High | Estimate returns unavailable without a sourced table for the requested year |
| Distance or tax uses IEEE-754 floats | High | Parse kilometres into integer metres and rates into integer minor units and basis points |
| Sample clients appear in an empty workspace | Medium | Migrations insert no sample rows; empty-state tests and e2e cover a new workspace |
| Unauthenticated business routes return 404 | Medium | Unauthenticated stubs return 401 for every business path, matching the investments fail-closed pattern |
| Linking a personal account to two businesses mixes P&L | Medium | Account-link uniqueness is enforced per account; API test refuses a second link |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: dedicated linked cash or bank accounts, cash-basis invoices, payment by linking a matching posted income row, mileage as a log until reimbursed, numeric P&L without charts, tax estimates only from sourced tables, and reports still unavailable. Correct the cash-basis or dedicated-account assumption now if it is wrong.
