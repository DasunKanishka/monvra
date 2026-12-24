# Tasks: planning — V1

Source spec: `spec/SPEC-planning.md`  
Plan: `tasks/plan.md`

## Task 1: Add recurrence dates and unpaid occurrence rules

**Description:** Put host-independent recurrence and occurrence status rules in the domain package. A created, skipped, or projected bill writes no journal.

**Acceptance criteria:**

- [x] Weekly, monthly, and yearly next-due dates stay on calendar dates in Asia/Colombo, clamping month-end overflow to the last valid day
- [x] An occurrence stays unpaid until it is linked to a posted, non-reversed transaction or marked skipped
- [x] A reversed linked row returns the occurrence to unpaid; linking writes no journal

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: `packages/domain` still has no host imports

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/recurrence.ts`
- `packages/domain/src/recurrence.test.ts`
- `packages/domain/src/bill-occurrence.ts`
- `packages/domain/src/bill-occurrence.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Derive savings-goal progress from linked posted contributions

**Description:** Compute goal progress from linked posted contributions. Reserving a planned contribution does not move bank money.

**Acceptance criteria:**

- [x] Progress equals the sum of linked posted, non-reversed contribution amounts in integer minor units
- [x] A reversed linked contribution does not count toward progress
- [x] A planned contribution amount is returned separately and does not change a derived account balance

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: fixtures are synthetic posted rows only

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/savings-goal.ts`
- `packages/domain/src/savings-goal.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Generate integer loan amortisation schedules

**Description:** Generate a monthly loan schedule from remaining principal, an annual integer-ratio rate, and a payment amount. Put any leftover remainder on the final payment.

**Acceptance criteria:**

- [x] Each scheduled payment splits into integer principal and interest portions from remaining principal
- [x] Interest uses the annual rate divided by 12 with integer rounding; leftover remainder lands on the final payment
- [x] Linking a posted payment reduces remaining principal by the scheduled principal portion and writes no journal

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no floating-point currency arithmetic

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/loan-schedule.ts`
- `packages/domain/src/loan-schedule.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 4: Project 12-month cash-flow from derived cash and bank balances

**Description:** Project cash for up to 12 months from current derived cash and bank balances plus unpaid scheduled items. Keep actual and projected balances distinct.

**Acceptance criteria:**

- [x] The projection starts from current derived cash and bank balances and applies unpaid scheduled items
- [x] Credit-card liability is listed separately and is not treated as spendable cash
- [x] A what-if override changes the projection only and does not mutate posted balances

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: projection rows are derived, not stored as posted balances

**Dependencies:** Task 1, Task 3

**Files likely touched:**

- `packages/domain/src/cash-flow.ts`
- `packages/domain/src/cash-flow.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 5: Compute full safe-to-spend without double-counting envelope reserves

**Description:** Extend the budgeting figure so full safe-to-spend lists every term and subtracts only the uncovered remainder of bills, loan payments, and planned goal contributions in the horizon.

**Acceptance criteria:**

- [x] Full safe-to-spend lists unallocated, reserved, unpaid bills, loan payments due, goal contributions, covered-by-envelope, and the resulting figure
- [x] A commitment already covered by a linked envelope's reserved available amount is not subtracted twice
- [x] The default horizon is the current open budget period, or the current calendar month when no period is open

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: the existing budgeting `safeToSpend` tests still describe the pending figure until the planning read replaces it

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**

- `packages/domain/src/full-safe-to-spend.ts`
- `packages/domain/src/full-safe-to-spend.test.ts`
- `packages/domain/src/safe-to-spend.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Classify in-app reminders and convert planning figures with FX snapshots

**Description:** Classify due-within-7-days and overdue unpaid occurrences, and convert a posted planning amount into the planning currency only when the journal stored an FX snapshot.

**Acceptance criteria:**

- [x] An unpaid occurrence due within 7 days or already overdue is classified as an in-app reminder
- [x] A same-currency amount needs no conversion; a foreign-currency amount converts with the stored snapshot
- [x] A missing snapshot leaves the amount unconverted and does not invent a rate

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: conversion reuses existing integer FX helpers

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/planning-reminder.ts`
- `packages/domain/src/planning-reminder.test.ts`
- `packages/domain/src/planning-fx.ts`
- `packages/domain/src/planning-fx.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 7: Add planning migrations for PostgreSQL and D1

**Description:** Add explicit `0009_planning` migrations for bills, occurrences, goals, contributions, loans, and loan payments. Create no sample schedules.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create owner-scoped planning tables with integer minor units
- [x] Bill, goal, and loan rows belong to a user id
- [x] Existing migrate tests still forbid sample inserts, and pre-planning SQL still creates no planning tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0009_planning`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0009_planning.postgres.sql`
- `packages/infra-db/migrations/0009_planning.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Occurrences, goals, loans, and projections use integer minor units and imply no journal
- [x] Cash-flow keeps posted and projected balances distinct and excludes card liability from spendable cash
- [x] Full safe-to-spend does not double-count a linked envelope reserve; planning migrations insert no sample schedules
- [x] Review with human before HTTP and UI work

## Task 8: Add gated bill routes that create, skip, and link without posting journals

**Description:** Let an enrolled user create a weekly, monthly, or yearly bill, skip an occurrence, and link a posted payment. These writes post no journal.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can create a bill with expected integer amount and next due date, including an optional expense category and source account
- [x] Creating, skipping, or linking a bill does not change a derived account balance; another user cannot read the rows

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated bill create returns 401 rather than 404

**Dependencies:** Task 1, Task 7

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/planning.ts`
- `apps/api/src/app.planning.test.ts`
- `apps/api/src/log.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Add gated savings-goal routes and linked contribution progress

**Description:** Let an enrolled user create a savings goal, set a planned contribution, and link a posted contribution. Reserving the planned amount does not move bank money.

**Acceptance criteria:**

- [x] An enrolled user can create a goal with a target and planned contribution
- [x] Linking a posted contribution updates progress and leaves derived account balances unchanged by the link itself
- [x] Another user cannot read the goal rows

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: creating a goal writes no journal

**Dependencies:** Task 2, Task 8

**Files likely touched:**

- `apps/api/src/planning.ts`
- `apps/api/src/app.planning.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Add gated loan routes, generated schedules, and linked payments

**Description:** Let an enrolled user create a loan, read the generated schedule, and link a posted payment that reduces remaining principal by the principal portion.

**Acceptance criteria:**

- [x] An enrolled user can create a loan with principal, integer-ratio rate, payment amount, and next due date, and read the generated schedule
- [x] Linking a posted payment reduces remaining principal by the principal portion and writes no journal
- [x] Another user cannot read the loan rows

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: remaining principal stays in integer minor units after a linked payment

**Dependencies:** Task 3, Task 8

**Files likely touched:**

- `apps/api/src/planning.ts`
- `apps/api/src/app.planning.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 11: Read cash-flow, in-app reminders, and full safe-to-spend

**Description:** Return the 12-month projection, due and overdue reminders, and full safe-to-spend from owner-scoped planning rows and posted ledger balances.

**Acceptance criteria:**

- [x] Cash-flow starts from derived cash and bank balances, keeps actual and projected balances distinct, and lists card liability separately
- [x] Due-within-7-days and overdue unpaid occurrences appear as in-app reminders; no email or push is sent
- [x] Full safe-to-spend lists every term and does not subtract an amount already reserved in a linked envelope; a missing FX snapshot stays unconverted

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a what-if query does not change posted balances

**Dependencies:** Task 4, Task 5, Task 6, Task 8, Task 9, Task 10

**Files likely touched:**

- `apps/api/src/planning.ts`
- `apps/api/src/budgeting.ts`
- `apps/api/src/app.planning.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 12: Include planning records in export and deletion

**Description:** Include bills, occurrences, goals, contributions, loans, and loan payments in account export, remove them on password-confirmed deletion, and audit bill, goal, loan, link, and skip changes.

**Acceptance criteria:**

- [x] Account export includes that user's planning records and no other user's rows
- [x] Password-confirmed deletion removes those planning records
- [x] Bill, goal, loan, link, and skip changes write audit events without payees, notes, balances, or commitment names in routine logs

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: deletion of one user leaves another user's planning rows

**Dependencies:** Task 8, Task 9, Task 10, Task 11

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/planning.ts`
- `apps/api/src/app.planning.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Commitments and derived figures

- [x] Creating, skipping, linking, or projecting a commitment leaves derived account balances unchanged
- [x] An occurrence stays unpaid until linked or skipped, and a reversed linked row returns it to unpaid
- [x] Cash-flow, reminders, and full safe-to-spend read owner-scoped planning rows

## Task 13: Add the signed-in planning surface for bills and reminders

**Description:** Open Planning in the signed-in shell. Let the user create a bill, see unpaid occurrences, skip or link a posted payment, and see due and overdue reminders. Empty books stay empty. Reports remain unavailable.

**Acceptance criteria:**

- [x] An enrolled user can open Planning, create a monthly bill, and see the unpaid occurrence
- [x] Due-within-7-days and overdue unpaid occurrences show as in-app reminders
- [x] Reports remain unavailable; empty books show no fake bills or sample schedules

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: signed-in empty books show no invented planning figures

**Dependencies:** Task 8, Task 11

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/planning/planning-panel.tsx`
- `apps/web/src/components/planning/planning-panel.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 14: Add goals, loans, cash-flow, and full safe-to-spend surfaces

**Description:** Let the signed-in user create a goal and a loan, see goal progress and remaining principal, read the 12-month projection with actual and projected columns, and read full safe-to-spend terms.

**Acceptance criteria:**

- [x] An enrolled user can create a goal and a loan and see progress and remaining principal
- [x] Cash-flow shows actual and projected columns and does not treat card liability as spendable cash
- [x] Full safe-to-spend lists every term; the budget screen no longer says those commitments wait for planning

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: reports remain unavailable

**Dependencies:** Task 9, Task 10, Task 11, Task 13

**Files likely touched:**

- `apps/web/src/components/planning/planning-panel.tsx`
- `apps/web/src/components/planning/planning-panel.test.tsx`
- `apps/web/src/components/budget/budget-panel.tsx`
- `apps/web/src/components/budget/budget-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Surfaces

- [x] Empty books show an honest empty planning state
- [x] Reports remain unavailable
- [x] Due and overdue reminders appear in-app

## Task 15: Add planning e2e coverage and keep reports unavailable

**Description:** Cover the enrolled planning path in Playwright: post a synthetic LKR expense, create a monthly bill, link the posted row, confirm the cash balance changed only because of the posting, and read full safe-to-spend.

**Acceptance criteria:**

- [x] Enrolled user posts an LKR expense, creates a monthly bill, links the posted row, and sees the occurrence paid
- [x] The cash balance changed only because of the posting; full safe-to-spend is readable
- [x] Keyboard can create a bill; reports remain unavailable
- [x] axe or equivalent runs on the planning screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Planning

**Dependencies:** Task 13, Task 14

**Files likely touched:**

- `apps/web/e2e/planning.spec.ts`
- `apps/web/e2e/budget.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 16: Update planning docs, security model, privacy draft, and checklist

**Description:** Document recurring bills, cash-flow, goals, loans, reminders, and full safe-to-spend. Mark A3, C1, C2, and C4 present only after the criteria pass. Leave C3 not started. Do not claim reports.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe planning behaviour and the remaining unavailable reports module
- [x] Feature checklist records A3, C1, C2, and C4 as planning and leaves C3 not started
- [x] Docs do not claim history detection, auto-post, email reminders, Monte Carlo, reports, production deploy, or sample schedules

**Verification:**

- [x] Manual check: docs do not claim reports, investments, business, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 12, Task 15

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 17: Review planning against the spec

**Description:** Run the planning success criteria and fix gaps without expanding into C3, reports, email, history detection, auto-post, or sample schedules.

**Acceptance criteria:**

- [x] Spec success criteria 1–16 pass
- [x] No Monte Carlo, report, household, investment, business, sample schedule, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose planning path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 16

**Files likely touched:**

- Planning files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
