# Implementation Plan: ledger — V1

Source spec: `spec/SPEC-ledger.md`

## Overview

Add real double-entry books on top of identity and manual FX: user financial accounts, posting categories, balanced journals, transactions, transfers, splits, card payments, opening balances, reversals, derived balances, reconciliation, audit events, export and deletion, and local unposted drafts. Dogfood on local/Docker PostgreSQL. Do not import statements, allocate budgets, invent balances, or add a live FX feed.

## Architecture Decisions

These follow the approved ledger spec, the data model, ADR-003, ADR-004, and ADR-006.

- Domain owns journal balancing, posting builders, split totals, transfer and card-payment rules, reversal, derived balances, and reconciliation matching. `packages/domain` stays host-independent.
- Ledger rows belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- Money stays integer minor units. Amount input is parsed from a decimal string using the currency exponent. Posted amounts keep the original currency.
- Same-currency journals balance when debit minor units equal credit minor units. Cross-currency journals balance through FX clearing and exchange-difference accounts. A remainder is never dropped.
- Assets and expenses increase with debit. Liabilities, equity, and income increase with credit. Each posting stores direction plus a positive integer amount.
- Account balances are derived from posted postings. No independent stored balance is treated as authoritative.
- Posted journals are immutable. Corrections write reversing or compensating journals. A failed PostgreSQL post rolls back the whole journal.
- A new user starts with system ledger accounts only: opening-balance equity, FX clearing, exchange-difference income, exchange-difference expense, uncategorised income, and uncategorised expense. No sample banks, transactions, or balances are inserted.
- User financial accounts are bank, cash, or credit card, each backed by an asset or liability ledger account and a catalogue currency.
- Categories are posting targets mapped to income or expense ledger accounts. Budget amounts and tags stay in `budgeting`.
- Cross-currency posting uses the FX lookup already built: latest manual or user-override rate on or before the transaction date, or a one-off override. The journal stores that snapshot. A missing rate fails closed.
- Ledger schema lands through Monvra migrations `0005_ledger` for PostgreSQL and D1. Existing tests that forbid ledger tables are updated when those tables land.
- Ledger endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403.
- Reconciliation records a statement date and balance, marks cleared transactions, and finishes only when the cleared total matches. It never invents a balancing transaction.
- Unposted drafts stay on the device and do not change posted balances.
- Account export includes ledger records. Deletion removes them through `ON DELETE CASCADE` from `"user"`.
- Work stays on `develop`. `master` stays protected. Imports, budgets, and reports stay unavailable.

## Dependency Graph

```
journal balancing + posting builders + FX clearing domain
        │
        ▼
ledger migrations (Postgres + D1)
        │
        ▼
accounts and categories API
        │
        ├── accounts and categories UI
        │
        ▼
same-currency transaction posting API
        │
        ├── transfers, splits, cards, opening balances, reversals
        │
        ├── transaction UI
        │
        ▼
cross-currency posting
        │
        ├── reconciliation
        ├── audit, export, deletion
        └── local drafts
                  │
                  ▼
            e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Add same-currency journal balancing and integer postings
- [x] Task 2: Add transfer, split, card-payment, opening-balance, and reversal builders
- [x] Task 3: Add cross-currency posting through FX clearing
- [x] Task 4: Add ledger migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Unbalanced journals fail; transfers are not income or expense
- [x] Cross-currency posting fails closed without a rate
- [x] Ledger migrations apply on PostgreSQL and insert no sample books
- [x] Review with human before HTTP and UI work

### Phase 2: Accounts and categories

- [x] Task 5: Add gated accounts and categories API
- [x] Task 6: Add accounts and categories UI in the signed-in shell

### Checkpoint: Accounts

- [x] Unauthenticated and password-only sessions cannot read or write accounts
- [x] An enrolled user can create a bank, cash, or card account and a category
- [x] Empty books show no fake balances; imports, budgets, and reports stay unavailable

### Phase 3: Posting

- [x] Task 7: Add same-currency income and expense posting API
- [x] Task 8: Add transfers, splits, card payments, opening balances, and reversals API
- [x] Task 9: Add transaction UI that shows derived balances
- [x] Task 10: Add cross-currency posting with stored FX snapshots

### Checkpoint: Posting

- [x] Posted journals stay balanced and immutable
- [x] Reversal restores the previous derived balance plus the documented correction
- [x] A missing FX rate fails closed; original amounts stay on the transaction

### Phase 4: Reconciliation, records, drafts

- [x] Task 11: Add reconciliation sessions
- [ ] Task 12: Record audit events and include ledger records in export and deletion
- [ ] Task 13: Save local unposted transaction drafts

### Checkpoint: Records

- [ ] Reconciliation mismatch stays visible and invents no transaction
- [ ] Export and deletion cover the owner’s books
- [ ] Drafts do not change posted balances

### Phase 5: Verification, docs, review

- [ ] Task 14: Add ledger e2e coverage and keep later modules unavailable
- [ ] Task 15: Update ledger docs, security model, privacy draft, and checklist
- [ ] Task 16: Review ledger against the spec

### Checkpoint: Complete

- [ ] Spec success criteria 1–15 are met
- [ ] No import, budget, tag, household, sample books, or paid FX feed were added
- [ ] Ready for review

## Parallelization Opportunities

- Tasks 2 and 3 are sequential after Task 1.
- Task 4 can start after Task 1 if table names are already chosen.
- Task 6 depends on Task 5. Task 9 depends on Tasks 7 and 8.
- Task 10 depends on Task 3 and Task 7.
- Task 13 can proceed after Task 9.
- Task 15 can start after runtime behaviour exists.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Posting uses IEEE-754 floats | High | Parse decimal strings to integer minor units; add a test that fails if posting goes through floating-point amounts |
| Unbalanced or partial journals reach the books | High | Domain rejects unbalanced journals; PostgreSQL posting uses one transaction; add a rollback test |
| Transfers or card payments post as income or expense | High | Domain builders and API tests assert income and expense totals stay unchanged |
| Cross-currency posting invents a rate or drops a remainder | High | Reuse FX lookup; fail closed; post clearing and exchange-difference lines |
| Ledger rows leak across users or skip TOTP | High | Reuse `requireEnrolledSession`; filter every query by owner user id |
| Account deletion leaves ledger rows behind | High | `ON DELETE CASCADE` from `"user"`; deletion test covers accounts, journals, and transactions |
| Reconciliation invents a balancing entry | High | Finish only when cleared totals match; mismatch stays an error state |
| Existing migrate tests forbid ledger tables | Medium | Update those assertions in the migration task, after `0005_ledger` exists |
| Scope creep into imports, budgets, or tags | High | Ledger only; later modules stay unavailable; B2 and A1–A4 remain not started |

## Open Questions

None blocking. Spec assumptions were accepted on 2026-12-23.
