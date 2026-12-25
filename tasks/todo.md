# Tasks: recurrence-detect — V1

Source spec: `spec/SPEC-recurrence-detect.md`  
Plan: `tasks/plan.md`

## Task 1: Group posted history and detect cadence candidates

**Description:** Group eligible posted history and emit a candidate only when the most recent run has at least 3 exact-amount posts and exactly one weekly, monthly, or yearly cadence. Domain helpers write no journal and create no bill.

**Acceptance criteria:**

- [x] Expense posts group by linked merchant, otherwise by normalised payee
- [x] An expense with no merchant and an empty payee is skipped
- [x] Transfer and card-payment posts group by source account, destination account, currency, and exact amount
- [x] Three exact monthly LKR posts become a candidate; two posts do not
- [x] A varying amount, a missed period, income, a reversed row, or an ambiguous cadence does not become a candidate

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`
- [x] Manual check: domain sources still import no host modules

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/recurrence-detect.ts`
- `packages/domain/src/recurrence-detect.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts` if a new forbidden import appears

**Estimated scope:** Medium: 3-4 files

## Task 2: Omit existing bills and match stored dismissals

**Description:** Drop a candidate that already matches a non-archived bill with the same cadence, expected amount, currency, and name. Hide a dismissed candidate while its stored evidence transaction-id set is unchanged. A later matching post can surface it again.

**Acceptance criteria:**

- [x] A matching non-archived bill omits the candidate
- [x] A dismissal with the same evidence ids hides the candidate
- [x] A new matching transaction id makes the candidate eligible again
- [x] Dismissal matching writes no journal

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/domain test`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/recurrence-detect.ts`
- `packages/domain/src/recurrence-detect.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 2-3 files

## Checkpoint: Domain

- [x] Three exact monthly LKR posts become a candidate
- [x] Two posts, a varying amount, a missed period, or an ambiguous cadence do not
- [x] A stored dismissal hides the same evidence set
- [x] Domain detection helpers stay free of host imports
- [x] Review with human before HTTP and UI work

## Task 3: Add dismissal tables if required

**Description:** Add PostgreSQL and D1 SQL for workspace-scoped recurrence dismissals. Insert no sample rows. Register the migration after `0016_third_party_migration`.

**Acceptance criteria:**

- [x] PostgreSQL migration creates the dismissal table with workspace, actor, group key, amount, currency, cadence, and evidence ids
- [x] Matching D1 SQL exists
- [x] Migration tests assert order and that no sample dismissal is inserted

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/infra-db test`

**Dependencies:** Task 2

**Files likely touched:**

- `packages/infra-db/migrations/0017_recurrence_detect.postgres.sql`
- `packages/infra-db/migrations/0017_recurrence_detect.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 4 files

## Task 4: Detect candidates without writing books

**Description:** Add on-demand `GET /api/planning/recurrence` that loads posted history, merchant links, non-archived bills, and dismissals, then returns computed candidates. Collapse transfer and card-payment rows by `transferId`. Detection writes no journal and creates no bill.

**Acceptance criteria:**

- [x] GET returns a candidate after three matching posted LKR expenses
- [x] GET does not change derived balances or bill count
- [x] Empty books return an empty candidate list
- [x] Existing `/api/planning/bills` request shapes stay unchanged

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 3

**Files likely touched:**

- `apps/api/src/planning.ts` or `apps/api/src/recurrence-detect.ts`
- `apps/api/src/app.ts`
- `apps/api/src/planning.test.ts` or a new API test file

**Estimated scope:** Medium: 3-5 files

## Task 5: Accept a candidate through planning bill create and persist dismiss

**Description:** Accept recomputes candidates, creates a bill through the existing planning create path, and leaves past posts unlinked. Dismiss stores the candidate identity and evidence ids. A missing candidate fails closed.

**Acceptance criteria:**

- [x] Accept creates an ordinary bill with the detected name, amount, currency, cadence, and next due date
- [x] Accept leaves matching past posts unlinked and writes no extra journal
- [x] Dismiss persists and hides the same evidence set
- [x] Accept or dismiss of a gone candidate fails closed

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/planning.ts` or `apps/api/src/recurrence-detect.ts`
- API tests
- Planning bill-create helper if accept reuses it

**Estimated scope:** Medium: 3-5 files

## Task 6: Keep detection behind session, workspace, and write-role gates

**Description:** Require an enrolled TOTP session. Scope detection by workspace. Let a viewer GET candidates. Refuse viewer accept and dismiss. Include dismissals in account export and deletion. Add the dismissal table to household deletion. Add unauthenticated 401 stubs.

**Acceptance criteria:**

- [x] Unauthenticated detection returns 401
- [x] A password-only session returns 403
- [x] A viewer can GET candidates and cannot accept or dismiss
- [x] One member cannot read another member's personal candidates
- [x] Account export includes dismissals; deletion removes them

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/api test`

**Dependencies:** Task 4, Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/household.ts`
- `apps/api/src/planning.ts` or `apps/api/src/recurrence-detect.ts`
- API tests

**Estimated scope:** Medium: 3-5 files

## Checkpoint: API

- [x] Detection does not change a derived balance or bill count
- [x] Accept creates a bill and leaves past posts unlinked
- [x] Dismiss persists for the same evidence set
- [x] Unauthenticated detection returns 401

## Task 7: Offer on-demand detection, accept, and dismiss on Planning

**Description:** Add a Planning detection list with an on-demand run, accept, and dismiss. Keep manual bill create. A viewer can read candidates and cannot accept or dismiss. Empty books show an honest empty detection state.

**Acceptance criteria:**

- [x] Planning can run detection and show a candidate
- [x] Accept creates a bill visible on the existing bill list
- [x] Dismiss removes the candidate from the list
- [x] Manual bill create still works
- [x] Read-only Planning hides accept and dismiss

**Verification:**

- [x] Tests pass: `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can run detection and accept

**Dependencies:** Task 4, Task 5

**Files likely touched:**

- `apps/web/src/components/planning/planning-panel.tsx`
- `apps/web/src/components/planning/planning-panel.test.tsx`

**Estimated scope:** Small: 2 files

## Checkpoint: Surfaces

- [x] Manual bill create still works
- [x] Keyboard can run detection and accept
- [x] Empty books stay empty until the user posts, imports, migrates, or accepts a real suggestion

## Task 8: Add recurrence-detect e2e coverage

**Description:** Cover enrolled detection of three matching LKR expenses, accept, unchanged cash balance beyond the original postings, and axe on Planning.

**Acceptance criteria:**

- [x] Enrolled user posts three matching LKR expenses, runs detection, and accepts the candidate
- [x] The new bill appears and past posts stay unlinked
- [x] Cash balance changed only because of the original postings
- [x] axe or equivalent runs on the Planning detection surface

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Planning

**Dependencies:** Task 6, Task 7

**Files likely touched:**

- `apps/web/e2e/planning.spec.ts`

**Estimated scope:** Small: 1-2 files

## Task 9: Update detection docs, security model, privacy draft, and checklist

**Description:** Document user-approved recurrence detection, persisted dismissals, and remaining later modules. Mark C1 history detection present only after the criteria pass.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe recurrence detection and remaining later modules
- [x] Feature checklist records C1 history detection as present only after the criteria pass
- [x] Docs do not claim income detection, auto-link, unused-subscription claims, sample suggestions, or production deploy

**Verification:**

- [x] Manual check: docs do not claim auto-link or sample suggestions
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 6, Task 8

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 10: Review recurrence-detect against the spec

**Description:** Run the recurrence-detect success criteria and fix gaps without expanding into income detection, amount bands, auto-scan, auto-link, unused-subscription claims, sample suggestions, or production hardening.

**Acceptance criteria:**

- [x] Spec success criteria 1–14 pass
- [x] No income detection, amount bands, auto-scan, auto-link, unused-subscription claims, sample suggestions, floating-point money, or detection library was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose detection path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 9

**Files likely touched:**

- Recurrence-detect files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
