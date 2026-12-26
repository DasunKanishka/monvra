# Tasks: loan-payoff — V1

Source spec: `spec/SPEC-loan-payoff.md`  
Plan: `tasks/plan.md`

## Task 1: Simulate calendar payoff with integer interest and extra

**Description:** Simulate one strategy from already-loaded debts. Honour each debt's next due date, charge existing monthly integer interest, apply the scheduled or minimum payment, and add extra on the current target's due date. Domain helpers write no journal and change no remaining principal.

**Acceptance criteria:**

- [x] Interest matches existing loan-schedule rounding for the same remaining principal and rate
- [x] Extra lands on the current target's due date
- [x] Distinct calendar due dates stay distinct
- [x] An overdue next due date is treated as today
- [x] A leftover remainder lands on the last payment

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`
- [x] Manual check: domain sources still import no host modules

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/loan-payoff.ts`
- `packages/domain/src/loan-payoff.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts` if a new forbidden import appears

**Estimated scope:** Medium: 3-4 files

## Task 2: Order snowball and avalanche, roll payments, and fail closed

**Description:** Snowball orders by remaining principal. Avalanche orders by interest rate. A finished debt rolls its payment into the extra pool. Mixed currencies, missing card terms, and a payment that does not cover interest fail closed.

**Acceptance criteria:**

- [x] Snowball pays the smaller remaining principal first
- [x] Avalanche pays the higher interest rate first
- [x] A finished debt rolls its payment to the next target
- [x] Mixed currencies fail closed
- [x] Missing card terms, or a payment that does not cover interest, fail closed

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/loan-payoff.ts`
- `packages/domain/src/loan-payoff.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 2-3 files

## Checkpoint: Domain

- [x] Two LKR debts with an extra payment produce a payoff date and interest total
- [x] Mixed currencies, missing card terms, or a payment that does not cover interest fail closed
- [x] Domain payoff helpers stay free of host imports
- [x] Review with human before HTTP and UI work

## Task 3: Add card payoff term tables

**Description:** Add PostgreSQL and D1 SQL for workspace-scoped card payoff terms. Insert no sample rows. Register the migration after `0017_recurrence_detect`.

**Acceptance criteria:**

- [x] PostgreSQL migration creates the card-term table with workspace, card account, rate, minimum payment, currency, and next due date
- [x] Matching D1 SQL exists
- [x] Migration tests assert order and that no sample term is inserted

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/infra-db test`

**Dependencies:** Task 2

**Files likely touched:**

- `packages/infra-db/migrations/0018_loan_payoff.postgres.sql`
- `packages/infra-db/migrations/0018_loan_payoff.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 4 files

## Task 4: Return both strategies without writing books

**Description:** Add on-demand `GET /api/planning/payoff` that loads outstanding loans, unpaid due dates, derived card liabilities, and stored card terms, then returns snowball and avalanche plans for the requested extra amount. A run writes no journal and changes no remaining principal.

**Acceptance criteria:**

- [x] GET returns both strategies for two outstanding LKR loans and an extra amount
- [x] GET does not change remaining principal, unpaid schedule rows, derived balances, cash-flow, or safe-to-spend
- [x] Empty books return an honest empty payoff result
- [x] Existing `/api/planning/loans` request shapes stay unchanged

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 3

**Files likely touched:**

- `apps/api/src/loan-payoff.ts` or `apps/api/src/planning.ts`
- `apps/api/src/app.ts`
- `apps/api/src/planning.test.ts` or a new API test file

**Estimated scope:** Medium: 3-5 files

## Task 5: Persist card payoff terms

**Description:** Save APR, minimum payment, and next due date for a workspace credit card. Terms use the card's own currency. A missing card, a non-card account, or a minimum that does not cover interest fails closed.

**Acceptance criteria:**

- [x] Saving terms for an outstanding LKR card persists and is returned on the next GET
- [x] An outstanding card with missing terms fails the planner run closed
- [x] Terms for a non-card account are rejected
- [x] Saving terms writes no journal

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/loan-payoff.ts` or `apps/api/src/planning.ts`
- API tests

**Estimated scope:** Medium: 3-5 files

## Task 6: Keep payoff behind session, workspace, and write-role gates

**Description:** Require an enrolled TOTP session. Scope payoff by workspace. Let a viewer GET a plan and stored terms. Refuse viewer term saves. Include card terms in account export and deletion. Add the card-term table to household deletion. Add unauthenticated 401 stubs.

**Acceptance criteria:**

- [x] Unauthenticated payoff returns 401
- [x] A password-only session returns 403
- [x] A viewer can GET a plan and cannot save card terms
- [x] One member cannot read another member's personal card terms
- [x] Account export includes card terms; deletion removes them

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 4, Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/household.ts`
- `apps/api/src/planning.ts`
- `apps/api/src/loan-payoff.ts`
- API tests

**Estimated scope:** Medium: 3-5 files

## Checkpoint: API

- [x] A planner run does not change remaining principal or derived balances
- [x] Card terms persist
- [x] Mixed-currency debts fail closed
- [x] Unauthenticated payoff returns 401

## Task 7: Offer card terms, extra amount, and both strategies on Planning

**Description:** Add a Planning payoff surface with card-term entry, extra-amount input, and both strategy results. Keep loan create and payment link. A viewer can read a plan and cannot save terms. Empty books show an honest empty payoff state.

**Acceptance criteria:**

- [x] Planning can save card terms, enter an extra amount, and show both strategies
- [x] Existing loan create and payment link still work
- [x] Read-only Planning hides card-term saves
- [x] Empty books show an honest empty payoff state

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can save card terms and run the planner

**Dependencies:** Task 4, Task 5

**Files likely touched:**

- `apps/web/src/components/planning/planning-panel.tsx`
- `apps/web/src/components/planning/planning-panel.test.tsx`
- `apps/web/src/components/planning/payoff-panel.tsx` if the planning panel would otherwise grow too far

**Estimated scope:** Medium: 2-3 files

## Checkpoint: Surfaces

- [x] Existing loan create and payment link still work
- [x] Keyboard can save card terms and run the planner
- [x] Empty books stay empty until the user creates a real loan or posts a real card balance

## Task 8: Add loan-payoff e2e coverage

**Description:** Cover enrolled payoff of two LKR loans and an outstanding LKR card, both strategies with an extra amount, unchanged cash and remaining principals, and axe on Planning.

**Acceptance criteria:**

- [x] Enrolled user creates two LKR loans, stores card terms, and runs both strategies with an extra amount
- [x] Cash and remaining principals stay unchanged after the planner run
- [x] axe or equivalent runs on the Planning payoff surface

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Planning

**Dependencies:** Task 6, Task 7

**Files likely touched:**

- `apps/web/e2e/planning.spec.ts`

**Estimated scope:** Small: 1-2 files

## Task 9: Update payoff docs, security model, privacy draft, and checklist

**Description:** Document snowball and avalanche planners, persisted card terms, and remaining later modules. Mark C4 snowball and avalanche present only after the criteria pass.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe payoff planners and remaining later modules
- [x] Feature checklist records C4 snowball and avalanche as present only after the criteria pass
- [x] Docs do not claim rewritten schedules, extra posted payments, mixed-currency conversion, invented card terms, sample debts, or production deploy

**Verification:**

- [x] Manual check: docs do not claim rewritten schedules or invented card terms
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 6, Task 8

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 10: Review loan-payoff against the spec

**Description:** Run the loan-payoff success criteria and fix gaps without expanding into rewritten schedules, extra posted payments, mixed-currency conversion, invented card terms, sample debts, or production hardening.

**Acceptance criteria:**

- [x] Spec success criteria 1–14 pass
- [x] No rewritten schedules, extra posted-payment path, mixed-currency conversion, invented card terms, sample debts, floating-point money, or amortisation library was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose payoff path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 9

**Files likely touched:**

- Loan-payoff files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
