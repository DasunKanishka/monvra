# Tasks: intelligence — V1

Source spec: `spec/SPEC-intelligence.md`  
Plan: `tasks/plan.md`

## Task 1: Match merchants from normalised aliases

**Description:** Put host-independent merchant alias matching in the domain package. Matching trims and ignores case. A linked merchant does not rewrite the original raw description.

**Acceptance criteria:**

- [x] An alias matches a payee or raw description after trim and case normalisation
- [x] A non-matching string does not select that merchant
- [x] `packages/domain` still has no host imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: matching helpers do not rewrite original descriptions

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/merchant.ts`
- `packages/domain/src/merchant.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 2: Evaluate rules and refuse ineligible suggestions

**Description:** Evaluate a prioritised rule against a posted row using V1 conditions. Reversed rows never match. Transfers and credit-card payments receive no income or expense category suggestion.

**Acceptance criteria:**

- [x] A rule matches only when its enabled conditions match, including an integer amount range
- [x] A reversed row produces no suggestion
- [x] A transfer or credit-card payment produces no income or expense category suggestion

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: amount conditions use integer minor units

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/categorisation-rule.ts`
- `packages/domain/src/categorisation-rule.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Build a reclassification journal that leaves cash unchanged

**Description:** Build a balanced reclassification journal that moves a posted income, expense, or refund amount from the current category account to a new category account. Cash, bank, and card accounts are not posted.

**Acceptance criteria:**

- [x] An expense reclassification debits the new category account and credits the old category account for the same integer amount
- [x] The journal has no cash, bank, or card posting
- [x] A reversed, transfer, or card-payment row is refused

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: original posted journals stay immutable in the domain helper

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/reclassification.ts`
- `packages/domain/src/reclassification.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 4: Compute health-score factors in integer basis points

**Description:** Compute the five labelled health-score factors and an overall integer score. Omit unavailable factors. Return unavailable when no factor can be computed. Do not invent a peer comparison.

**Acceptance criteria:**

- [x] Each available factor lists integer inputs and a basis-point result using the plan formulas
- [x] A missing input leaves that factor unavailable and omits it from the overall score
- [x] The score is unavailable when no factor can be computed

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no floating-point score arithmetic and no population comparison

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/health-score.ts`
- `packages/domain/src/health-score.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 5: Derive insights and bounded assistant answers

**Description:** Derive local insights and answer the bounded assistant queries from posted, budget, and planning figures. Answers are labelled calculated and write no journal.

**Acceptance criteria:**

- [x] Insights name uncategorised posted spend, a negative envelope remaining, a watchlist breach, or a bill due within 7 days, and cite the records used
- [x] The assistant answers safe-to-spend, named-category spend, unpaid bills due, and cash plus bank balances from the supplied figures
- [x] An assistant answer is labelled calculated and does not invent a missing figure

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: assistant helpers contain no posting path

**Dependencies:** Task 4

**Files likely touched:**

- `packages/domain/src/insights.ts`
- `packages/domain/src/assistant.ts`
- `packages/domain/src/insights.test.ts`
- `packages/domain/src/assistant.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Add intelligence migrations for PostgreSQL and D1

**Description:** Add explicit `0012_intelligence` migrations for merchants, aliases, rules, conditions, actions, transaction-merchant links, category corrections, and health-score snapshots. Create no sample merchants or rules.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create owner-scoped intelligence tables with integer minor units and basis points
- [x] Merchant, rule, link, correction, and snapshot rows belong to a user id
- [x] Existing migrate tests still forbid sample inserts, and pre-intelligence SQL still creates no intelligence tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0012_intelligence`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0012_intelligence.postgres.sql`
- `packages/infra-db/migrations/0012_intelligence.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Merchant matching, rules, reclassification, health score, insights, and assistant use integer units
- [x] Creating a merchant or rule implies no journal
- [x] Intelligence migrations insert no sample merchants or rules
- [x] Review with human before HTTP and UI work

## Task 7: Add gated merchant and rule routes

**Description:** Let an enrolled user create a merchant, an alias, and a rule. Creating these records writes no journal and does not recategorise existing transactions.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can create a merchant, an alias, and a prioritised rule
- [x] Another user cannot read the intelligence rows; creating a rule leaves posted categories and balances unchanged

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated intelligence create returns 401 rather than 404

**Dependencies:** Task 6

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/log.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: List suggestions and accept a merchant without changing balances

**Description:** Return derived merchant and category suggestions for matching posted rows. Accepting a merchant links it, keeps the original raw description, and leaves balances unchanged. Watchlists also match the linked merchant display name.

**Acceptance criteria:**

- [x] Matching posted rows produce suggestions that stay unapplied until accepted
- [x] Accepting a merchant keeps `rawDescription` and does not change any derived account balance
- [x] A watchlist payee filter matches the linked merchant display name

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: listing suggestions does not change categories

**Dependencies:** Task 1, Task 2, Task 7

**Files likely touched:**

- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/api/src/budgeting.ts`
- `packages/domain/src/watchlist.ts`
- `packages/domain/src/watchlist.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Accept a posted category through reclassification

**Description:** Let an enrolled user accept a category suggestion on a posted, non-reversed income, expense, or refund. Write a reclassification journal, update the transaction or split category, and leave cash balances unchanged.

**Acceptance criteria:**

- [x] Accepting a category writes a reclassification journal and updates the posted category used by budget spent
- [x] The original journal stays posted and the cash, bank, or card balance stays unchanged
- [x] A reversed, transfer, mismatched, or another user's row fails closed

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a failed category accept leaves the original category and balance

**Dependencies:** Task 3, Task 8

**Files likely touched:**

- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/api/src/ledger.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Show import preview suggestions without auto-posting

**Description:** Let import preview show a proposed merchant or category from current rules. Commit posts only the values the user kept. Uncommitted preview changes no balances.

**Acceptance criteria:**

- [x] Preview may include a proposed merchant or category for a matching line
- [x] Committing posts only the merchant or category the user kept
- [x] An uncommitted preview writes no journal and changes no balances

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: discarding a preview leaves books unchanged

**Dependencies:** Task 2, Task 8

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/web/src/components/import/import-panel.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 11: Read health score, insights, and assistant answers

**Description:** Return an owner-scoped health score, insights, and bounded assistant answers from posted, budget, and planning figures. Generative answers stay unavailable.

**Acceptance criteria:**

- [x] The health score lists available factors and stays unavailable when no factor can be computed
- [x] Insights cite uncategorised spend, budget or watchlist breaches, and bills due within 7 days
- [x] The assistant answers the bounded queries as calculated figures and writes no journal; generative answers stay unavailable

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: another user cannot read the score, insights, or assistant answers

**Dependencies:** Task 4, Task 5, Task 7

**Files likely touched:**

- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 12: Include intelligence records in export and deletion

**Description:** Include merchants, aliases, rules, conditions, actions, transaction-merchant links, category corrections, and health-score snapshots in account export, remove them on password-confirmed deletion, and audit intelligence changes.

**Acceptance criteria:**

- [x] Account export includes that user's intelligence records and no other user's rows
- [x] Password-confirmed deletion removes those intelligence records
- [x] Merchant, rule, correction, and snapshot changes write audit events without merchant names, rule text, payees, raw descriptions, assistant questions, balances, or notes in routine logs

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: deletion of one user leaves another user's intelligence rows

**Dependencies:** Task 9, Task 11

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Records and derived figures

- [x] Creating a rule leaves posted categories and balances unchanged
- [x] Accepting a category writes a reclassification and leaves the cash balance unchanged
- [x] Health score, insights, and assistant reads stay owner-scoped

## Task 13: Add the signed-in intelligence surface for merchants, rules, and suggestions

**Description:** Open Intelligence in the signed-in shell. Let the user create a merchant and a rule, review suggestions, and accept a merchant or category. Empty books stay empty. Reports remain unavailable.

**Acceptance criteria:**

- [x] An enrolled user can open Intelligence, create a merchant and a rule, and see unapplied suggestions
- [x] Accepting a category shows the cash balance unchanged and the category updated
- [x] Reports remain unavailable; empty books show no fake merchants or sample rules

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: signed-in empty books show no invented intelligence figures

**Dependencies:** Task 7, Task 8, Task 9

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/intelligence/intelligence-panel.tsx`
- `apps/web/src/components/intelligence/intelligence-panel.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 14: Add health-score, insight, and assistant surfaces

**Description:** Let the signed-in user read the labelled health score, local insights, and calculated assistant answers, including an honest unavailable state.

**Acceptance criteria:**

- [x] The health score shows listed factors or an honest unavailable state
- [x] Insights and assistant answers appear as calculated local figures
- [x] Generative answers stay unavailable; reports remain unavailable

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: reports remain unavailable

**Dependencies:** Task 11, Task 13

**Files likely touched:**

- `apps/web/src/components/intelligence/intelligence-panel.tsx`
- `apps/web/src/components/intelligence/intelligence-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Surfaces

- [x] Empty books show an honest empty intelligence state
- [x] Reports remain unavailable
- [x] Accepted category changes do not appear as cash movement

## Task 15: Add intelligence e2e coverage and keep reports unavailable

**Description:** Cover the enrolled intelligence path in Playwright: post an uncategorised LKR expense, create a matching rule, accept the category suggestion, and see the cash balance unchanged and the category updated.

**Acceptance criteria:**

- [x] Enrolled user posts an uncategorised LKR expense, creates a matching rule, and accepts the category suggestion
- [x] The cash balance stays unchanged and the expense category updates
- [x] Keyboard can accept a suggestion; reports remain unavailable
- [x] axe or equivalent runs on the intelligence screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Intelligence

**Dependencies:** Task 13, Task 14

**Files likely touched:**

- `apps/web/e2e/intelligence.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Small: 1-2 files

## Task 16: Update intelligence docs, security model, privacy draft, and checklist

**Description:** Document merchants, rules, reclassification, the health score, the rule-based assistant, and remaining unavailable reports. Mark B6 and E3 present only after the criteria pass, and keep E2 CONDITIONAL.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe intelligence behaviour and the remaining unavailable reports module
- [x] Feature checklist records B6 and E3 as intelligence and notes that E2 stays CONDITIONAL while generative answers remain unavailable
- [x] Docs do not claim charts, generative answers, production deploy, or sample merchants

**Verification:**

- [x] Manual check: docs do not claim reports, generative answers, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 12, Task 15

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 17: Review intelligence against the spec

**Description:** Run the intelligence success criteria and fix gaps without expanding into auto-applied rules, generative answers, charts, reports, sample merchants, or paid services.

**Acceptance criteria:**

- [x] Spec success criteria 1–15 pass
- [x] No auto-applied rule, generative assistant, chart, report, household, sample merchant, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose intelligence path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 16

**Files likely touched:**

- Intelligence files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
