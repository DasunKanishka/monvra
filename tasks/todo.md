# Tasks: budgeting — V1

Source spec: `spec/SPEC-budgeting.md`  
Plan: `tasks/plan.md`

## Task 1: Add period bounds, envelope available amounts, and allocation math

**Description:** Put host-independent budget primitives in the domain package: period date bounds, envelope available amount, and integer allocation arithmetic.

**Acceptance criteria:**

- [x] Available amount equals allocated plus rollover minus spent, in integer minor units
- [x] A float allocation or leftover fractional digit is rejected
- [x] Overlapping period bounds for the same owner are rejected

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: `packages/domain` still has no host imports

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/budget-period.ts`
- `packages/domain/src/budget-period.test.ts`
- `packages/domain/src/envelope.ts`
- `packages/domain/src/envelope.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Derive spent and income from posted ledger activity

**Description:** Derive envelope spent, uncategorised spend, and funds available to allocate from posted activity. Do not count transfers or card payments as spend.

**Acceptance criteria:**

- [x] A posted expense in a mapped category increases spent; a refund reduces it; split lines count against their categories
- [x] A transfer, card payment, reversed row, or `excludedFromBudget` row does not count as spent
- [x] Posted non-excluded income increases funds available to allocate; uncategorised expense is reported separately

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic posted rows only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/budget-activity.ts`
- `packages/domain/src/budget-activity.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 3: Convert budget figures with stored FX snapshots

**Description:** Convert a posted amount into the budget currency only when the journal stored an FX snapshot. A missing snapshot fails closed for that amount.

**Acceptance criteria:**

- [x] A same-currency amount needs no conversion
- [x] A foreign-currency amount converts with the stored snapshot and integer rounding
- [x] A missing snapshot leaves the amount unconverted and does not invent a rate

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: conversion uses existing integer FX helpers

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/budget-fx.ts`
- `packages/domain/src/budget-fx.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 4: Apply rollover modes and compute safe-to-spend terms

**Description:** Compute rollover from a closed period and a V1 safe-to-spend figure that lists every term without subtracting planning commitments.

**Acceptance criteria:**

- [x] Rollover `none`, `positive`, and `positive_and_negative` produce the specified carry amounts
- [x] Safe-to-spend lists income, allocations, reserved envelope amounts, and spent without double-counting a posted expense
- [x] The safe-to-spend result does not subtract bills, loans, or savings goals

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: default rollover mode is `none`

**Dependencies:** Task 1, Task 2

**Files likely touched:**

- `packages/domain/src/budget-rollover.ts`
- `packages/domain/src/budget-rollover.test.ts`
- `packages/domain/src/safe-to-spend.ts`
- `packages/domain/src/safe-to-spend.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Match tags and watchlists

**Description:** Match posted transactions to tags and watchlists by tag, category, or raw payee, and detect an in-app breach when an optional period amount is exceeded.

**Acceptance criteria:**

- [x] A watchlist matches posted rows by tag, category, or raw payee string
- [x] A period total uses integer minor units
- [x] An optional amount breach is reported; merchant normalisation is not required

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: matching does not import intelligence or reporting code

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/watchlist.ts`
- `packages/domain/src/watchlist.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 6: Add budgeting migrations for PostgreSQL and D1

**Description:** Add explicit `0008_budgeting` migrations for periods, envelopes, allocations, transfers, tags, and watchlists. Create no sample budgets.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create owner-scoped budget tables with integer minor units
- [x] Envelope, tag, and watchlist rows belong to a user id
- [x] Existing migrate tests still forbid sample inserts, and pre-budget SQL still creates no budget tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0008_budgeting`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0008_budgeting.postgres.sql`
- `packages/infra-db/migrations/0008_budgeting.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Allocations keep integer minor units and do not imply a journal
- [x] Spent omits transfers, card payments, reversed rows, and excluded rows
- [x] Missing FX snapshots fail closed; budget migrations insert no sample budgets
- [ ] Review with human before HTTP and UI work

## Task 7: Add gated period and envelope routes that do not change balances

**Description:** Let an enrolled user create a period and envelopes, including a category-mapped envelope. Creating them writes no journal.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can create a monthly or custom period and a mapped envelope
- [x] Creating a period or envelope does not change a derived account balance; another user cannot read the rows

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated period create returns 401

**Dependencies:** Task 1, Task 6

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/budgeting.ts`
- `apps/api/src/app.budget.test.ts`
- `apps/api/src/log.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Allocate and transfer envelope amounts without posting journals

**Description:** Let an enrolled user allocate integer amounts to envelopes and move amounts between envelopes in the same period. These writes post no journal.

**Acceptance criteria:**

- [x] An allocation uses integer minor units in the period currency
- [x] An envelope transfer changes available amounts and leaves derived account balances unchanged
- [x] A failed allocate or transfer leaves no partial budget write

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: PostgreSQL rollback leaves no orphan allocation after a forced failure

**Dependencies:** Task 7

**Files likely touched:**

- `apps/api/src/budgeting.ts`
- `apps/api/src/app.budget.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 9: Read spent, remaining, available-to-allocate, and unconverted amounts

**Description:** Return derived budget figures from posted ledger rows, including unconverted foreign amounts when a snapshot is missing.

**Acceptance criteria:**

- [x] Spent, remaining, and available-to-allocate match posted activity for the period
- [x] A foreign-currency amount with a stored snapshot converts into the budget currency
- [x] A missing snapshot is listed as unconverted and does not invent a rate

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a transfer does not change envelope spent

**Dependencies:** Task 2, Task 3, Task 8

**Files likely touched:**

- `apps/api/src/budgeting.ts`
- `apps/api/src/app.budget.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 10: Close a period and carry rollover into the next period

**Description:** Close an open period, store rollover by envelope mode, and keep the closed period reconstructable after the next period opens.

**Acceptance criteria:**

- [x] Closing a period stores rollover according to each envelope mode
- [x] The next period can open without overlapping the closed period
- [x] Reading the closed period still returns its stored allocations and rollover

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: default rollover remains `none` unless the envelope chose otherwise

**Dependencies:** Task 4, Task 9

**Files likely touched:**

- `apps/api/src/budgeting.ts`
- `apps/api/src/app.budget.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 11: Add tags, watchlists, excluded-from-budget, and in-app alerts

**Description:** Let an enrolled user tag posted transactions, save watchlists, mark a posted transaction excluded from budget, and read in-app overspend or watchlist alerts.

**Acceptance criteria:**

- [x] An enrolled user can tag a posted transaction and create a watchlist over a tag or category
- [x] Marking `excludedFromBudget` omits that row from spent
- [x] Negative envelope remaining or a watchlist breach appears as an in-app alert; another user cannot read these rows

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: excluding a posted expense restores envelope remaining without changing the account balance

**Dependencies:** Task 5, Task 9

**Files likely touched:**

- `apps/api/src/budgeting.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.budget.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 12: Include budget records in export and deletion

**Description:** Include budget, tag, and watchlist records in account export, remove them on password-confirmed deletion, and audit allocation, transfer, and period close.

**Acceptance criteria:**

- [x] Account export includes that user's budget periods, envelopes, allocations, tags, and watchlists and no other user's rows
- [x] Password-confirmed deletion removes those budget records
- [x] Allocation, transfer, and period close write audit events without amounts, payees, or tag names in routine logs

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: deletion of one user leaves another user's budget rows

**Dependencies:** Task 8, Task 10, Task 11

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/budgeting.ts`
- `apps/api/src/app.budget.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Allocations and derived figures

- [x] Allocate and transfer leave derived account balances unchanged
- [x] Spent and remaining follow posted ledger rows
- [x] Closing a period stores reconstructable rollover

## Task 13: Add the signed-in budget surface

**Description:** Replace the unavailable Budgets state with period create, envelope allocate, spent, remaining, available-to-allocate, and safe-to-spend terms. Empty books stay empty. Reports remain unavailable.

**Acceptance criteria:**

- [x] An enrolled user can create a period, map an envelope, allocate an amount, and see spent and remaining
- [x] Safe-to-spend lists every term and states that bills, loans, and savings wait for planning
- [x] Reports remain unavailable; empty books show no fake envelopes or figures

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: signed-in empty books show no invented budget figures

**Dependencies:** Task 9, Task 10, Task 11

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/budget/budget-panel.tsx`
- `apps/web/src/components/budget/budget-panel.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 14: Add tag, watchlist, and excluded-from-budget controls

**Description:** Let the signed-in user tag a posted transaction, open a watchlist, see an in-app alert, and mark a transaction excluded from budget.

**Acceptance criteria:**

- [x] An enrolled user can assign a tag and open a matching watchlist
- [x] An overspend or watchlist breach is visible in the UI
- [x] Marking a posted transaction excluded from budget updates remaining and leaves the account balance unchanged

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: reports remain unavailable

**Dependencies:** Task 11, Task 13

**Files likely touched:**

- `apps/web/src/components/budget/budget-panel.tsx`
- `apps/web/src/components/ledger/transaction-list.tsx`
- `apps/web/src/components/ledger/transaction-list.test.tsx`
- `apps/web/src/components/budget/budget-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Surfaces

- [x] Empty books show an honest empty budget state
- [x] Reports remain unavailable
- [x] Overspend and watchlist breaches show in-app alerts

## Task 15: Add budget e2e coverage and keep reports unavailable

**Description:** Cover the enrolled budget path in Playwright: post a synthetic LKR expense, allocate a mapped envelope, move an amount, confirm the cash balance is unchanged, and keep reports unavailable.

**Acceptance criteria:**

- [x] Enrolled user posts an LKR expense, allocates a mapped envelope, and sees spent and remaining
- [x] Moving an envelope amount leaves the cash balance unchanged
- [x] Keyboard can complete allocation; reports remain unavailable
- [x] axe or equivalent runs on the budget screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Budgets

**Dependencies:** Task 13, Task 14

**Files likely touched:**

- `apps/web/e2e/budget.spec.ts`
- `apps/web/e2e/ledger.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 16: Update budgeting docs, security model, privacy draft, and checklist

**Description:** Document envelopes, allocations, rollover, tags, watchlists, and bounded safe-to-spend. Mark A1, A2, and A4 present only after the criteria pass. Leave A3 incomplete while planning commitments remain absent. Do not claim reports.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe budgeting behaviour and the remaining unavailable reports module
- [x] Feature checklist records A1, A2, and A4 as budgeting and leaves A3 incomplete
- [x] Docs do not claim full safe-to-spend, email alerts, reports, production deploy, or sample budgets

**Verification:**

- [x] Manual check: docs do not claim reports, planning commitments, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 12, Task 15

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 17: Review budgeting against the spec

**Description:** Run the budgeting success criteria and fix gaps without expanding into planning, reports, email alerts, or sample budgets.

**Acceptance criteria:**

- [x] Spec success criteria 1–15 pass
- [x] No recurring bill, loan, savings goal, report, household, sample budget, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose budget path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 16

**Files likely touched:**

- Budgeting files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
