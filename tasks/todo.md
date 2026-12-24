# Tasks: investments — V1

Source spec: `spec/SPEC-investments.md`  
Plan: `tasks/plan.md`

## Task 1: Parse quantity millionths and integer price ratios

**Description:** Put host-independent quantity and price-ratio parsing in the domain package. Quantity is integer millionths. A unit price is a positive integer ratio. No IEEE-754 floats are stored.

**Acceptance criteria:**

- [x] A decimal quantity string parses to integer millionths, and a value that cannot be represented at that scale fails closed
- [x] A decimal unit-price string parses to a positive integer ratio of quote-currency minor units
- [x] `packages/domain` still has no host imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no floating-point quantity or price persistence helpers

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/quantity.ts`
- `packages/domain/src/quantity.test.ts`
- `packages/domain/src/security-price.ts`
- `packages/domain/src/security-price.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Consume FIFO lots and apply a split without floating-point cost

**Description:** Consume oldest remaining lots first on a sell, refuse an oversell, keep leftover cost in integer minor units, and apply a split that multiplies quantity while preserving total cost basis.

**Acceptance criteria:**

- [x] A sell consumes oldest lots first and leaves remaining cost in integer minor units
- [x] A sell that exceeds remaining quantity fails closed and changes no lots
- [x] A split multiplies remaining quantity and preserves total cost basis

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no floating-point cost-basis arithmetic

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/holding-lot.ts`
- `packages/domain/src/holding-lot.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Build balanced buy, sell, dividend, and fee journals

**Description:** Build same-currency journals for a buy, sell, cash dividend, and cash fee against a settlement ledger account and a portfolio investment-asset account. Realised gain or loss uses consumed FIFO cost basis.

**Acceptance criteria:**

- [x] A buy debits the investment-asset account and credits the settlement account for the cash amount
- [x] A sell debits settlement for net proceeds, credits the investment-asset account for consumed cost, and posts realised gain or loss for the difference
- [x] A cash dividend and a cash fee post balanced income or expense journals and do not require a quantity change for the dividend

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: every built journal has equal debit and credit totals

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/investment-posting.ts`
- `packages/domain/src/investment-posting.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 4: Value holdings from stored prices and convert with FX fail-closed

**Description:** Look up the latest price on or before a date, compute market value, unrealised gain, and allocation, and convert a foreign holding only with a stored FX rate. A missing price or rate fails closed.

**Acceptance criteria:**

- [x] Price lookup uses the latest stored price on or before the requested date
- [x] A holding with no price on or before the date is unvalued and omitted from the valued total
- [x] A foreign holding value converts only with a stored rate on or before the valuation date; a missing rate stays unconverted

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: conversion reuses existing integer FX helpers

**Dependencies:** Task 1, Task 2

**Files likely touched:**

- `packages/domain/src/holding-valuation.ts`
- `packages/domain/src/holding-valuation.test.ts`
- `packages/domain/src/investments-fx.ts`
- `packages/domain/src/investments-fx.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Compute numeric TWR, MWR, and benchmark comparison

**Description:** Compute time-weighted and money-weighted return from dated cash flows and stored valuations. Return unavailable when a required price is missing or MWR does not converge. Compare a user-entered benchmark series as numbers only.

**Acceptance criteria:**

- [x] TWR uses valuations at each external cash-flow date in the requested range
- [x] MWR returns unavailable when a required valuation is missing or the solver does not converge
- [x] A user-entered benchmark series can be read as start and end values without drawing a chart

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: money and quantity inputs remain integers

**Dependencies:** Task 4

**Files likely touched:**

- `packages/domain/src/portfolio-return.ts`
- `packages/domain/src/portfolio-return.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 6: Add investments migrations for PostgreSQL and D1

**Description:** Add explicit `0010_investments` migrations for portfolios, securities, prices, investment transactions, lots, and benchmark series. Create no sample portfolios.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create owner-scoped investment tables with integer minor units and integer quantity scale units
- [x] Portfolio, security, price, transaction, lot, and benchmark rows belong to a user id
- [x] Existing migrate tests still forbid sample inserts, and pre-investments SQL still creates no investment tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0010_investments`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0010_investments.postgres.sql`
- `packages/infra-db/migrations/0010_investments.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Quantity, lots, journals, and valuations use integer units and never invent a price
- [x] A buy, sell, dividend, or fee journal balances; recording a price implies no journal
- [x] Market value stays distinct from posted cash; investments migrations insert no sample portfolios
- [x] Review with human before HTTP and UI work

## Task 7: Add gated portfolio and security routes

**Description:** Let an enrolled user create a portfolio linked to an existing cash or bank account and create a user-defined security. Creating a portfolio also creates its investment-asset ledger account and writes no holdings.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can create a portfolio linked to an existing LKR cash or bank account and create a security with name, optional ticker, and quote currency
- [x] Another user cannot read the portfolio or security rows; creating them writes no sample holdings

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated portfolio create returns 401 rather than 404

**Dependencies:** Task 6

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/investments.ts`
- `apps/api/src/app.investments.test.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/log.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Add gated manual price and CSV price routes

**Description:** Let an enrolled user append a manual price and preview-then-commit a CSV of prices for existing securities. Price writes post no journal.

**Acceptance criteria:**

- [x] An enrolled user can enter a manual price with source and effective date
- [x] CSV preview reports unknown tickers and does not create securities; commit appends prices and skips duplicates
- [x] Recording or importing a price does not change a derived account balance

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: lookup returns the latest price on or before a requested date

**Dependencies:** Task 1, Task 7

**Files likely touched:**

- `apps/api/src/investments.ts`
- `apps/api/src/app.investments.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Post buys, sells, dividends, fees, and splits atomically

**Description:** Let an enrolled user record a buy, sell, cash dividend, cash fee, or split. Cash-moving events post a balanced journal and update lots in one unit. A failed post changes neither balances nor lots.

**Acceptance criteria:**

- [x] A buy reduces the settlement account's derived balance and opens a FIFO lot
- [x] A sell consumes oldest lots, posts realised gain or loss, and fails closed on insufficient quantity with no journal
- [x] A cash dividend posts income without changing quantity; a split changes quantity, preserves cost basis, and writes no journal

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a failed oversell leaves the settlement balance unchanged

**Dependencies:** Task 2, Task 3, Task 7

**Files likely touched:**

- `apps/api/src/investments.ts`
- `apps/api/src/app.investments.test.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Read holdings, valuation, returns, and benchmarks

**Description:** Return owner-scoped holdings with quantity, cost basis, market value, gains, allocation, numeric TWR/MWR, and a user-entered benchmark series. Keep holding value out of cash-flow and safe-to-spend.

**Acceptance criteria:**

- [x] Holdings list remaining quantity and cost basis; a holding with no price is unvalued
- [x] Market value is distinct from the settlement account's posted cash; safe-to-spend and cash-flow still ignore holding market value
- [x] TWR and MWR are numeric when every required price exists, otherwise unavailable; a missing FX rate leaves a foreign value unconverted

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: another user cannot read holdings or returns

**Dependencies:** Task 4, Task 5, Task 8, Task 9

**Files likely touched:**

- `apps/api/src/investments.ts`
- `apps/api/src/app.investments.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 11: Include investment records in export and deletion

**Description:** Include portfolios, securities, prices, investment transactions, lots, and benchmark series in account export, remove them on password-confirmed deletion, and audit portfolio, price, and trade changes.

**Acceptance criteria:**

- [x] Account export includes that user's investment records and no other user's rows
- [x] Password-confirmed deletion removes those investment records
- [x] Portfolio, security, price, trade, dividend, fee, and split changes write audit events without security names, tickers, quantities, prices, balances, or notes in routine logs

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: deletion of one user leaves another user's investment rows

**Dependencies:** Task 8, Task 9, Task 10

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/investments.ts`
- `apps/api/src/app.investments.test.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Postings and derived figures

- [x] A cash-moving investment event changes the settlement balance only through its journal
- [x] Recording a price leaves derived balances unchanged
- [x] Holdings, gains, and returns read owner-scoped lots and stored prices

## Task 12: Add the signed-in investments surface for portfolios, securities, buys, and prices

**Description:** Open Investments in the signed-in shell. Let the user create a portfolio and security, record a buy, and enter a price. Empty books stay empty. Reports remain unavailable.

**Acceptance criteria:**

- [x] An enrolled user can open Investments, create a portfolio and security, and record a buy
- [x] Entering a price shows market value distinct from posted cash
- [x] Reports remain unavailable; empty books show no fake holdings or sample tickers

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: signed-in empty books show no invented investment figures

**Dependencies:** Task 7, Task 8, Task 9

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/investments/investments-panel.tsx`
- `apps/web/src/components/investments/investments-panel.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 13: Add sell, dividend, fee, split, holdings, gains, and returns surfaces

**Description:** Let the signed-in user sell, record a dividend, fee, or split, read holdings, gains, allocation, unvalued rows, numeric returns, and a benchmark series.

**Acceptance criteria:**

- [x] An enrolled user can record a sell, dividend, fee, and split and see updated quantity and cost basis
- [x] Holdings show market value, unrealised gain, and allocation; an unpriced holding is listed as unvalued
- [x] Numeric TWR and MWR appear when available; reports remain unavailable

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: reports remain unavailable

**Dependencies:** Task 10, Task 12

**Files likely touched:**

- `apps/web/src/components/investments/investments-panel.tsx`
- `apps/web/src/components/investments/investments-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Surfaces

- [x] Empty books show an honest empty investments state
- [x] Reports remain unavailable
- [x] Market value is shown separately from posted cash

## Task 14: Add investments e2e coverage and keep reports unavailable

**Description:** Cover the enrolled investments path in Playwright: use an LKR cash or bank account, create a portfolio and security, record a buy, confirm the settlement balance changed because of the posting, enter a price, and see market value distinct from posted cash.

**Acceptance criteria:**

- [x] Enrolled user creates a portfolio and security, records a buy, and sees the settlement balance change because of the posting
- [x] Entering a price shows market value distinct from posted cash
- [x] Keyboard can record a buy; reports remain unavailable
- [x] axe or equivalent runs on the investments screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Investments

**Dependencies:** Task 12, Task 13

**Files likely touched:**

- `apps/web/e2e/investments.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Small: 1-2 files

## Task 15: Update investments docs, security model, privacy draft, and checklist

**Description:** Document manual portfolios, FIFO lots, stored prices, posted trades, and remaining unavailable reports. Mark D2 present only after the criteria pass, and keep live CSE prices out.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe investments behaviour and the remaining unavailable reports module
- [x] Feature checklist records D2 as investments and notes that live CSE prices stay out
- [x] Docs do not claim charts, live quotes, trade execution, business, production deploy, or sample portfolios

**Verification:**

- [x] Manual check: docs do not claim reports, live CSE prices, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 11, Task 14

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 16: Review investments against the spec

**Description:** Run the investments success criteria and fix gaps without expanding into live CSE data, charts, reports, trade execution, sample portfolios, or paid services.

**Acceptance criteria:**

- [x] Spec success criteria 1–16 pass
- [x] No live CSE feed, chart, report, household, business, sample portfolio, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose investments path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 15

**Files likely touched:**

- Investments files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
