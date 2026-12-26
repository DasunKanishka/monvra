# Tasks: long-term-planning — V1

Source spec: `spec/SPEC-long-term-planning.md`  
Plan: `tasks/plan.md`

## Task 1: Validate scenarios, assemble the pot, and average posted cash-flow

**Description:** Validate goal and retirement scenario inputs. Assemble the starting pot from converted cash, bank, and valued holdings. Average posted income and spending over the last 12 complete months. Fail closed when FX is missing, required fields are blank, or posted history is too thin and not overridden.

**Acceptance criteria:**

- [x] The pot adds cash, bank, and valued holdings and does not double-count settlement cash
- [x] Unvalued holdings are listed and omitted
- [x] A missing FX rate fails closed
- [x] Twelve-month averages ignore the current month, transfers, card payments, and reversed rows
- [x] Fewer than 3 complete months fails closed without overrides

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`
- [x] Manual check: domain sources still import no host modules

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/long-term-planning.ts`
- `packages/domain/src/long-term-planning.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts` if a new forbidden import appears

**Estimated scope:** Medium: 3-4 files

## Task 2: Run seeded monthly paths and report percentiles

**Description:** Simulate 1,000 monthly paths from an already-converted snapshot. Apply income, spending, inflation, scheduled debt payments, and one pot-level return and volatility. Return 10th/50th/90th integer pots. The same seed reproduces the same paths.

**Acceptance criteria:**

- [x] The same seed and inputs reproduce the same percentiles
- [x] Income and spending inflate yearly; debt payments do not
- [x] Scheduled loan and card payments reduce the path without subtracting remaining principal from the starting pot
- [x] Missing card terms fail closed
- [x] An end date more than 50 years from today fails closed

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/long-term-planning.ts`
- `packages/domain/src/long-term-planning.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 2-3 files

## Task 3: Fill historical assumptions, score success, and suggest 10th-percentile gaps

**Description:** Optionally fill return and volatility from stored price history, labelled as past performance. Score goal and retirement success. Compute calculated suggestions that would fund the 10th percentile. Inflation stays user-entered.

**Acceptance criteria:**

- [x] Historical fill stays unavailable without enough stored history
- [x] Filled figures can be overwritten
- [x] A goal succeeds when the target-date pot meets the inflated target
- [x] A retirement path succeeds only when the pot stays at or above zero through plan-until; omitted retirement income is zero
- [x] Suggestions target the 10th percentile and write no journal

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/long-term-planning.ts`
- `packages/domain/src/long-term-planning.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 2-3 files

## Checkpoint: Domain

- [x] A synthetic LKR pot with a stored seed produces reproducible 10th/50th/90th paths
- [x] Missing FX, missing assumptions, missing card terms, thin history without overrides, or an end date beyond 50 years fail closed
- [x] Domain long-term helpers stay free of host imports
- [x] Review with human before HTTP and UI work

## Task 4: Add long-term scenario tables

**Description:** Add PostgreSQL and D1 SQL for workspace-scoped scenario inputs and seed. Insert no sample rows. Register the migration after `0018_loan_payoff`.

**Acceptance criteria:**

- [x] PostgreSQL migration creates the scenario table with workspace, kind, outcome fields, assumptions, and seed
- [x] Matching D1 SQL exists
- [x] Migration tests assert order and that no sample scenario is inserted

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/infra-db test`

**Dependencies:** Task 3

**Files likely touched:**

- `packages/infra-db/migrations/0019_long_term_planning.postgres.sql`
- `packages/infra-db/migrations/0019_long_term_planning.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 4 files

## Task 5: Persist named scenarios

**Description:** Add create, list, and update for named scenarios. Persist inputs and seed only. Path results stay derived.

**Acceptance criteria:**

- [x] An enrolled writer can save a goal scenario and a retirement scenario
- [x] A later list returns the saved inputs and seed
- [x] Saving writes no journal

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/long-term-planning.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.long-term-planning.test.ts`

**Estimated scope:** Medium: 3 files

## Task 6: Return a run snapshot without writing books

**Description:** Return an authorised, already-converted snapshot for one saved scenario. The Worker does not run the 1,000 paths. A snapshot writes no journal and does not change cash-flow or safe-to-spend.

**Acceptance criteria:**

- [x] Snapshot includes pot, averages or overrides, debts, assumptions, seed, and unvalued holdings
- [x] Missing FX or missing card terms fail closed
- [x] Cash-flow, safe-to-spend, remaining principal, and derived balances stay unchanged

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/long-term-planning.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.long-term-planning.test.ts`
- `apps/api/src/planning.ts` only if a shared loader is required

**Estimated scope:** Medium: 3-4 files

## Task 7: Keep scenarios behind session, workspace, export, and write-role gates

**Description:** Require an enrolled TOTP session. Scope scenarios by workspace. Let a viewer read scenarios and snapshots. Refuse viewer saves. Include scenarios in account export and deletion. Add the scenario table to household deletion.

**Acceptance criteria:**

- [x] Unauthenticated scenario routes return 401
- [x] A password-only session cannot read or write scenarios
- [x] A viewer can read and cannot save
- [x] Another member cannot read personal scenarios
- [x] Export includes scenarios and deletion removes them

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 6

**Files likely touched:**

- `apps/api/src/long-term-planning.ts`
- `apps/api/src/app.long-term-planning.test.ts`
- `apps/api/src/household.ts`
- `apps/api/src/planning.ts` if export lives there

**Estimated scope:** Medium: 3-4 files

## Checkpoint: API

- [x] A snapshot does not change balances, remaining principal, cash-flow, or safe-to-spend
- [x] Scenario inputs and seed persist
- [x] Missing FX fails closed
- [x] Unauthenticated scenario routes return 401

## Task 8: Offer scenarios, browser Monte Carlo, percentiles, and suggestions on Planning

**Description:** Add goal and retirement forms, historical fill and overwrite, seed entry, browser-side 1,000-path run, percentile results, unvalued holdings, and calculated suggestions to the existing Planning surface.

**Acceptance criteria:**

- [x] Empty books show an honest empty long-term state
- [x] The browser runs the simulation from the snapshot
- [x] Results show 10th/50th/90th figures and a simulation disclaimer
- [x] Existing cash-flow, goals, loans, and payoff still work

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can save and run a scenario

**Dependencies:** Task 6

**Files likely touched:**

- `apps/web/src/components/planning/planning-panel.tsx`
- `apps/web/src/components/planning/long-term-panel.tsx`
- `apps/web/src/components/planning/long-term-panel.test.tsx`
- `apps/web/src/components/planning/planning-panel.test.tsx`

**Estimated scope:** Medium: 4 files

## Checkpoint: Surfaces

- [x] Existing cash-flow, goals, loans, and payoff still work
- [x] Keyboard can save and run a scenario
- [x] Empty books stay empty until the user saves a real scenario

## Task 9: Add long-term-planning e2e coverage

**Description:** Cover a synthetic LKR goal run, same-seed rerun, spending overwrite, and unchanged books. Keep report downloads later.

**Acceptance criteria:**

- [x] Enrolled user saves and runs a goal scenario from synthetic LKR books
- [x] The same seed reproduces the same percentiles
- [x] Cash, holdings, remaining principal, cash-flow, and safe-to-spend stay unchanged
- [x] Report PDF and XLSX stay later

**Verification:**

- [x] Tests pass: `pnpm test:e2e`

**Dependencies:** Task 8

**Files likely touched:**

- `apps/web/e2e/long-term-planning.spec.ts`
- `README.md` if the e2e command table lists covered modules

**Estimated scope:** Small: 1-2 files

## Task 10: Update long-term docs, security model, privacy draft, and checklist

**Description:** Document scenarios, browser Monte Carlo, fail-closed FX, labelled historical fill, and remaining later modules. Mark C3 present only after review.

**Acceptance criteria:**

- [x] README and CHANGELOG describe long-term scenarios
- [x] Security model and privacy draft mention scenario persistence, export, and redacted logs
- [x] Feature checklist still leaves C3 unclaimed until review passes

**Verification:**

- [x] Manual check: docs match the approved spec and do not claim generative answers or report downloads

**Dependencies:** Task 9

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 5 files

## Task 11: Review long-term-planning against the spec

**Description:** Run the long-term-planning success criteria and fix gaps without expanding into Worker Monte Carlo, invented FX or returns, market scrapes, generative answers, sample scenarios, or report downloads.

**Acceptance criteria:**

- [x] Spec success criteria 1–17 pass
- [x] No Worker Monte Carlo, invented FX or returns, market scrape, generative answers, sample scenarios, floating-point money, or report downloads were added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose long-term path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 10

**Files likely touched:**

- Long-term-planning files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
