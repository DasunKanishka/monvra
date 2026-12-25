# Implementation Plan: intelligence — V1

Source spec: `spec/SPEC-intelligence.md`

## Overview

Add owner-scoped local intelligence on top of the ledger, budgets, and planning: merchants and aliases, user rules, unapplied categorisation suggestions, reclassification of accepted posted categories, a labelled health score, deterministic insights, and a rule-based assistant. Creating a merchant or rule writes no journal. Accepting a merchant leaves cash balances unchanged and keeps the original raw description. Accepting a posted category writes a reclassification journal that leaves cash, bank, and card balances unchanged. Dogfood on local/Docker PostgreSQL. Do not auto-apply rules, open a generative assistant, draw charts, or open reports.

## Architecture Decisions

These follow the approved intelligence spec, the data model, ADR-003, ADR-004, and ADR-006.

- Domain owns merchant matching, rule evaluation, reclassification eligibility and journal shape, health-score factors, insight derivation, and assistant query rules. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Intelligence records belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- A new workspace starts with no merchants, aliases, rules, or health-score snapshots. Migrations insert no sample merchants or rules.
- Money stays integer minor units. Confidence and health-score factors use integer basis points. Posted amounts convert only with the journal FX snapshot. A missing snapshot fails closed for that figure.
- Merchant aliases match a trim-normalised, case-insensitive payee or raw description. Linking a merchant writes `transaction_merchant` and does not overwrite `rawDescription` or posted amounts. Watchlists that match a raw payee also match the linked merchant display name.
- Rules have priority and V1 conditions and actions from the spec. Suggestions are derived on read. Creating a rule, posting, or importing does not recategorise books. Reversed rows are skipped. Transfers and credit-card payments receive no income or expense category suggestion.
- Accepting a merchant writes no journal. Accepting a category on a posted, non-reversed income, expense, or refund writes a balanced reclassification journal whose postings touch only the old and new income or expense ledger accounts. The original journal stays immutable. `ledger_transaction.categoryId` or the matching split category is updated so budget spent follows the new category. Cash, bank, and card postings stay on the original journal.
- Import preview may show a proposed merchant or category from current rules. Commit posts only the values the user kept. Uncommitted preview changes no balances.
- Health-score V1 formulas, all integer:
  - Savings rate uses the current calendar month in the user's timezone. Income and expense exclude transfers and card payments. Rate basis points equal `(incomeMinor - expenseMinor) * 10000 / incomeMinor`. Unavailable when income is 0.
  - Emergency-fund coverage uses cash and bank posted balances and average monthly expense over the last three complete calendar months. Coverage is listed in hundredths of a month. A labelled local scale maps 6 months of coverage to 10000 basis points. Unavailable without three complete months of expense history or when average expense is 0. This scale is not a population comparison.
  - Debt-to-income uses current-month loan payment amounts from `planning` and current-month income. Factor score is `max(0, 10000 - dtiBasisPoints)`. No loans is a zero debt-to-income, not an unavailable factor. Unavailable when income is 0.
  - Budget adherence uses the current open budget period. Factor score is the share of envelopes whose remaining amount is not negative, in basis points. Unavailable when no period is open or no envelope exists.
  - Cash-flow stability uses the last three complete calendar months. A month is stable when posted income minus posted expense is not negative. Score is `stableMonthCount * 10000 / 3`. Unavailable without three complete months.
  - The overall score is the integer average of available factor scores. Unavailable factors are omitted. The score is unavailable when no factor can be computed. Snapshots store factor inputs and results.
- Insights are derived observations: uncategorised posted spend, negative envelope remaining, watchlist breach, and bills due within 7 days. Each insight cites the records used.
- The assistant accepts a bounded query set: current safe-to-spend, spend in a named category for the current period, unpaid bills due, and cash plus bank balances. Answers are labelled calculated. Generative answers stay unavailable. No assistant history table is required in V1.
- Intelligence schema lands through Monvra migration `0012_intelligence` for PostgreSQL and D1. Existing migrate tests that inspect pre-intelligence SQL keep forbidding sample inserts.
- Intelligence endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403. When auth is not configured, every intelligence route still stubs 401 rather than 404.
- Account export includes this user's merchants, aliases, rules, conditions, actions, transaction-merchant links, category corrections, and health-score snapshots. Password-confirmed deletion removes them.
- The signed-in shell opens Intelligence. Reports stay unavailable. Household stays unopened.
- Routine logs redact merchant names, rule text, assistant questions, payees, raw descriptions, balances, and notes.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
merchant matching
        │
        ├── rule evaluation and suggestion eligibility
        ├── reclassification journal
        └── health score, insights, and assistant queries
                │
                ▼
        intelligence migrations
                │
                ▼
        merchant and rule API
                │
                ├── suggestion and merchant-accept API
                ├── category reclassification API
                ├── import preview suggestions
                ├── health, insights, and assistant reads
                └── export and deletion
                        │
                        ├── intelligence UI: merchants, rules, suggestions
                        └── health, insights, and assistant UI
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Match merchants from normalised aliases
- [x] Task 2: Evaluate rules and refuse ineligible suggestions
- [x] Task 3: Build a reclassification journal that leaves cash unchanged
- [x] Task 4: Compute health-score factors in integer basis points
- [x] Task 5: Derive insights and bounded assistant answers
- [x] Task 6: Add intelligence migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Merchant matching, rules, reclassification, health score, insights, and assistant use integer units
- [x] Creating a merchant or rule implies no journal
- [x] Intelligence migrations insert no sample merchants or rules
- [x] Review with human before HTTP and UI work

### Phase 2: Intelligence API

- [x] Task 7: Add gated merchant and rule routes
- [x] Task 8: List suggestions and accept a merchant without changing balances
- [x] Task 9: Accept a posted category through reclassification
- [x] Task 10: Show import preview suggestions without auto-posting
- [x] Task 11: Read health score, insights, and assistant answers
- [x] Task 12: Include intelligence records in export and deletion

### Checkpoint: Records and derived figures

- [x] Creating a rule leaves posted categories and balances unchanged
- [x] Accepting a category writes a reclassification and leaves the cash balance unchanged
- [x] Health score, insights, and assistant reads stay owner-scoped

### Phase 3: UI

- [x] Task 13: Add the signed-in intelligence surface for merchants, rules, and suggestions
- [x] Task 14: Add health-score, insight, and assistant surfaces

### Checkpoint: Surfaces

- [x] Empty books show an honest empty intelligence state
- [x] Reports remain unavailable
- [x] Accepted category changes do not appear as cash movement

### Phase 4: Verification and docs

- [x] Task 15: Add intelligence e2e coverage and keep reports unavailable
- [x] Task 16: Update intelligence docs, security model, privacy draft, and checklist
- [x] Task 17: Review intelligence against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–15 are met
- [x] No auto-applied rule, generative assistant, chart, report, household, sample merchant, or paid service was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 through 5 can proceed after Task 1 if they do not share one source file.
- Task 6 can start after Task 1 if table names are already chosen.
- Tasks 8 and 11 depend on Task 6 and Task 7's enrolled-session route pattern. Task 9 depends on Tasks 3, 7, and 8. Task 10 depends on Tasks 2 and 8.
- Task 13 depends on Tasks 7 and 8. Task 14 depends on Tasks 11 and 13.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Accepting a category rewrites a posted journal or changes a cash balance | High | Reclassification tests assert the original journal stays posted and cash, bank, and card balances stay unchanged |
| Creating a rule or importing silently recategorises books | High | Suggestion reads stay derived; API tests assert rule create and import preview leave categories unchanged until accept or commit |
| Merchant linking overwrites the original raw description | High | Link tests assert `rawDescription` stays unchanged |
| Health score invents a missing factor or a peer comparison | High | Factor tests omit unavailable inputs and refuse a score when no factor can be computed |
| Assistant answers post, reverse, or recategorise | High | Assistant tests assert a query writes no journal and changes no category |
| Budget spent ignores a reclassified category | High | Reclassification updates `categoryId` or the split category; budget spent tests cover the new category |
| Sample merchants appear in an empty workspace | Medium | Migrations insert no sample rows; empty-state tests and e2e cover a new workspace |
| Unauthenticated intelligence routes return 404 | Medium | Unauthenticated stubs return 401 for every intelligence path, matching the business fail-closed pattern |
| Watchlists keep matching only the raw payee after a merchant link | Medium | Watchlist matching tests include the linked merchant display name |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: suggestions stay unapplied until accepted, merchant links keep the original raw description, posted category changes use a reclassification journal that leaves cash balances unchanged, the health score uses the listed integer formulas, the assistant stays rule-based, generative answers stay unavailable, and reports stay unavailable. Correct a health-score formula now if it is wrong.
