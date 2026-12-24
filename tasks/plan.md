# Implementation Plan: investments — V1

Source spec: `spec/SPEC-investments.md`

## Overview

Add owner-scoped manual portfolios on top of the ledger and FX: user-defined securities, append-only manual and CSV prices, FIFO lots, and buy, sell, cash dividend, cash fee, and split records. Cash-moving events post balanced journals so settlement-account balances stay honest. Market value, gains, allocation, TWR, and MWR stay derived and distinct from posted cash. Dogfood on local/Docker PostgreSQL. Do not fetch CSE prices, draw charts, execute trades, or open reports.

## Architecture Decisions

These follow the approved investments spec, the data model, ADR-003, ADR-004, and ADR-006.

- Domain owns quantity scale, integer price ratios, FIFO lots, split adjustment, price lookup, holding valuation, realised and unrealised gains, allocation, investments FX conversion, TWR, MWR, and the buy/sell/dividend/fee journal builders. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Investment records belong to the signed-in user. Every query filters by that user id. Household workspace ids wait for `household`.
- A new workspace starts with no portfolios, securities, prices, lots, or holdings. Migrations insert no sample tickers or sample trades.
- Money stays integer minor units. Quantity stays integer millionths (`1_000_000` = 1 whole unit). Unit prices are a positive integer ratio. Analysis figures use one investments currency, defaulting to the user's primary-currency preference. Posted cash converts only with the journal FX snapshot. A current foreign holding value converts only with the latest stored FX rate on or before the valuation date. A missing price or rate fails closed for that figure.
- A portfolio links to one existing `bank` or `cash` settlement account. Creating a portfolio also creates a portfolio investment-asset ledger account. No new `financial_account.kind` is added in V1.
- A buy, sell, cash dividend, or cash fee posts a balanced journal atomically with the investment transaction and lot update. Recording a price writes no journal. A manual split adjusts remaining lot quantity and preserves total cost basis; it writes no journal. A sell that exceeds remaining quantity posts nothing.
- V1 lot costing is FIFO. Consumed cost basis leaves the investment-asset account. The difference between net sale proceeds and consumed cost posts to realised investment gain or loss. System ledger accounts for dividend income, fee expense, and realised gain or loss are created when first needed, without sample holdings.
- Prices are append-only. Lookup uses the latest price on or before the requested date. CSV price import is preview-then-commit for securities the user already defined. Unknown tickers are reported. Duplicate security+date+source rows are skipped. Price CSV does not post journals.
- Market value, unrealised gain, and allocation use stored prices only. An unpriced holding is listed as unvalued and omitted from the valued total. Holding market value is not added to posted cash, safe-to-spend, or 12-month cash-flow.
- TWR uses valuations at each external cash-flow date. MWR is the internal rate of those dated cash flows. Money and quantity stay integer; the MWR solver may iterate and must return unavailable if it does not converge or if a required valuation has no price. A user-entered benchmark series is numeric only. Charts stay in `reporting`.
- Investment schema lands through Monvra migration `0010_investments` for PostgreSQL and D1. Existing migrate tests that inspect pre-investments SQL keep forbidding sample inserts.
- Investment endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403. When auth is not configured, every investment route still stubs 401 rather than 404.
- Account export includes this user's portfolios, securities, prices, investment transactions, lots, and benchmark series. Password-confirmed deletion removes them.
- The signed-in shell opens Investments. Reports stay unavailable. Business stays unopened.
- Routine logs redact security names, tickers, quantities, prices, balances, and notes.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
quantity scale and price ratios
        │
        ├── FIFO lots and splits
        ├── buy/sell/dividend/fee journals
        ├── price lookup, valuation, gains, allocation, investments FX
        └── TWR, MWR, and numeric benchmark comparison
                │
                ▼
        investments migrations
                │
                ▼
        portfolio and security API
                │
                ├── manual price and CSV price API
                ├── trade, dividend, fee, and split posting
                ├── holdings, valuation, returns, and benchmark reads
                └── export and deletion
                        │
                        ├── investments UI: portfolio, security, buy, price
                        └── sell, dividend, holdings, gains, and returns UI
                                │
                                ▼
                          e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain and schema

- [x] Task 1: Parse quantity millionths and integer price ratios
- [x] Task 2: Consume FIFO lots and apply a split without floating-point cost
- [x] Task 3: Build balanced buy, sell, dividend, and fee journals
- [x] Task 4: Value holdings from stored prices and convert with FX fail-closed
- [x] Task 5: Compute numeric TWR, MWR, and benchmark comparison
- [x] Task 6: Add investments migrations for PostgreSQL and D1

### Checkpoint: Domain and schema

- [x] Quantity, lots, journals, and valuations use integer units and never invent a price
- [x] A buy, sell, dividend, or fee journal balances; recording a price implies no journal
- [x] Market value stays distinct from posted cash; investments migrations insert no sample portfolios
- [x] Review with human before HTTP and UI work

### Phase 2: Investments API

- [x] Task 7: Add gated portfolio and security routes
- [x] Task 8: Add gated manual price and CSV price routes
- [x] Task 9: Post buys, sells, dividends, fees, and splits atomically
- [x] Task 10: Read holdings, valuation, returns, and benchmarks
- [x] Task 11: Include investment records in export and deletion

### Checkpoint: Postings and derived figures

- [x] A cash-moving investment event changes the settlement balance only through its journal
- [x] Recording a price leaves derived balances unchanged
- [x] Holdings, gains, and returns read owner-scoped lots and stored prices

### Phase 3: UI

- [x] Task 12: Add the signed-in investments surface for portfolios, securities, buys, and prices
- [x] Task 13: Add sell, dividend, fee, split, holdings, gains, and returns surfaces

### Checkpoint: Surfaces

- [x] Empty books show an honest empty investments state
- [x] Reports remain unavailable
- [x] Market value is shown separately from posted cash

### Phase 4: Verification and docs

- [x] Task 14: Add investments e2e coverage and keep reports unavailable
- [x] Task 15: Update investments docs, security model, privacy draft, and checklist
- [x] Task 16: Review investments against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–16 are met
- [x] No live CSE feed, chart, trade execution, report, household, business, sample portfolio, or paid service was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 through 5 can proceed after Task 1 if they do not share one source file.
- Task 6 can start after Task 1 if table names are already chosen.
- Tasks 8 and 10 depend on Task 6 and Task 7's enrolled-session route pattern. Task 9 depends on Tasks 2, 3, and 7.
- Task 12 depends on Tasks 7, 8, and 9. Task 13 depends on Tasks 9, 10, and 12.
- Do not parallelize migration work with API mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A buy or sell changes lots without a balanced journal, or posts a journal without updating lots | High | API tests assert settlement balance, lots, and journal commit or roll back together |
| An oversell posts a journal or leaves negative quantity | High | Domain FIFO refuses insufficient quantity; API test asserts no journal and unchanged lots |
| Market value is added into posted cash, safe-to-spend, or cash-flow | High | Holdings reads keep valuation separate; existing cash-flow and safe-to-spend tests still ignore holding value |
| A missing price is valued at cost, 1:1, or a fabricated CSE quote | High | Valuation tests fail closed and list the holding as unvalued |
| Quantity or price uses IEEE-754 floats | High | Parse from decimal strings into millionths and integer ratios; tests reject fractional stored units |
| CSV import invents securities or posts journals | Medium | Preview reports unknown tickers; commit writes price rows only |
| Sample portfolios appear in an empty workspace | Medium | Migrations insert no sample rows; empty-state tests and e2e cover a new workspace |
| Unauthenticated investment routes return 404 | Medium | Unauthenticated stubs return 401 for every investment path, matching the planning fail-closed pattern |
| MWR invents a return when it does not converge | Medium | Domain returns unavailable rather than a guessed rate |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: FIFO lots, millionths quantity scale, settlement against an existing cash or bank account, cash-moving trades post journals, market value stays out of posted cash and safe-to-spend, numeric TWR/MWR without charts, and live CSE data deferred. Correct the settlement-account or lot-method assumption now if it is wrong.
