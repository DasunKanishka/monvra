# Spec: recurrence-detect — V1

Status: approved  
Approved: 2026-12-25  
Module: `recurrence-detect`  
Depends on: `planning`, `ledger`, `intelligence`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Prior planning contract: `spec/SPEC-planning.md`  
Prior intelligence contract: `spec/SPEC-intelligence.md`

## Assumptions

1. This module owns user-approved detection of recurring bills from posted history, stored dismissals, and accept-to-create-bill. Manual bill create, occurrence skip and link, savings goals, loans, cash-flow, reminders, and full safe-to-spend stay in `planning`. Merchant records and aliases stay in `intelligence`. Ledger posting stays in `ledger`. Detection writes no journal, creates no bill, and changes no derived balance. Accepting a suggestion creates a bill through the existing planning create path.
2. Detection follows the selected workspace and membership. Queries filter by workspace. UI hiding is not access control. A missing `X-Monvra-Workspace` header uses the personal workspace. One member cannot read or dismiss another member's personal candidates. Detection requires an enrolled TOTP session.
3. A new workspace starts with no detection candidates and no dismissals. The module does not insert sample bills or sample suggestions. Empty books stay empty until the user posts, imports, migrates, or accepts a real suggestion.
4. V1 detection considers posted, non-reversed expenses, transfers, and card payments in the selected workspace. Recurring income, refunds, opening balances, and reversed rows stay out. Split expenses use the transaction amount, currency, date, payee, and merchant. Excluded-from-budget posts remain eligible because detection is about recurrence, not budget totals.
5. Expense posts group by linked merchant when a merchant id is present, otherwise by normalised payee using the existing merchant text normaliser. An expense with no merchant and an empty payee is skipped. Transfer and card-payment posts group by source financial account id, destination financial account id, currency, and exact amount, because those posts often have no merchant or payee. Amounts stay integer minor units. Two posts with different currencies never share a group.
6. A group becomes a candidate only when its most recent run contains at least 3 matching posts, every amount is the same exact integer, and each consecutive pair fits exactly one of weekly, monthly, or yearly. Date windows are calendar days: weekly intervals are 5 to 9 days; a monthly successor must fall within 3 days of `nextDueDate` for monthly; a yearly successor must fall within 7 days of `nextDueDate` for yearly. A missed period breaks the run. A pair that fits more than one cadence, or none, fails closed for that group. Varying amounts, including utility bills, stay out of V1.
7. The user runs detection on the Planning surface. Detection does not scan automatically after a post, import, or migration. Candidates are computed from current posted history and existing non-archived bills. A group that already matches a non-archived bill with the same cadence, expected amount, currency, and name is omitted.
8. Accepting a candidate creates a weekly, monthly, or yearly bill through the existing planning create path. Name comes from the merchant display name, the payee, or the transfer or card-payment account pair. Expected amount is the exact matched amount. Next due date is `nextDueDate` from the last matching posted date, even when that date is already past. Optional category and source account are filled only when every matching expense in the run shares them. Envelope stays unset. Past posts stay unlinked. An occurrence becomes paid only when the user later links a posted row on the existing planning surface. Accepting a transfer or card-payment candidate still creates a bill. Linking that transfer or card payment remains an explicit later user action. Once the bill exists, unpaid occurrences affect cash-flow and full safe-to-spend like any other bill.
9. Dismissing a candidate stores a workspace-scoped dismissal keyed by group identity, amount, currency, and cadence, plus the sorted matching transaction ids. The same candidate stays hidden while that evidence set is unchanged. A new matching post, a reversal, a merchant relink, or another change to the stored transaction-id set makes the candidate eligible to appear again. Dismiss writes no journal and creates no bill.
10. A viewer can run detection and read candidates. A viewer cannot accept or dismiss. Accept and dismiss require a write role. Detection, accept, and dismiss never invent an unused-subscription claim. Unused-subscription claims still require user-provided usage evidence.
11. Money stays integer minor units. Detection does not convert currencies and does not invent an FX rate. A foreign-currency candidate keeps its original currency on the created bill, matching existing bill create. Logs never contain payees, merchant names, bill names, notes, balances, or the matching transaction payloads.
12. Account export includes this workspace's detection dismissals with the user's allowed planning records. Password-confirmed deletion removes them. D1 SQL exists if a dismissal table is required. No sample rows are inserted.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, add a paid detection service, or train a model. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Loan payoff, long-term planning, report downloads, and hardening stay later.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Let the product owner find repeating posted payments and turn an approved suggestion into an ordinary recurring bill, without inventing schedules or rewriting books.

The user of this module is the product owner, running Monvra locally first. Success means they can post three matching LKR expenses, run detection on Planning, see a monthly candidate with the exact amount, dismiss one candidate, accept another, see the new bill on the existing planning surface with past posts still unlinked, and still keep derived balances unchanged until they post or link as they do today. No sample suggestions appear. C1 can be marked present for history detection only after these criteria pass.

## Tech Stack

Accepted from research, planning, ledger, intelligence, household, ADR-003, and ADR-004. No machine-learning library and no hosted detection service.

- Domain: host-independent grouping, cadence windows, candidate identity, and dismissal matching in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session and workspace gates
- Persistence: existing ledger, merchant, and planning tables. A dismissal table may store candidate identity and evidence ids. PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing Planning surface, with an on-demand detection list, accept, and dismiss
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Detection stays a deterministic in-process calculation.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform, spreadsheet-import, and third-party-migration commands remain.

```
Install:          pnpm install
Dev:              pnpm dev
Dev UI:           pnpm --filter @monvra/web dev
Dev API:          pnpm --filter @monvra/api dev
Build:            pnpm build
Lint:             pnpm lint
Format check:     pnpm format:check
Typecheck:        pnpm typecheck
Unit tests:       pnpm test
E2E tests:        pnpm test:e2e
Docker up:        docker compose up --build
Docker down:      docker compose down
Local health:     curl -sS http://127.0.0.1:8787/health
```

Cloud deploy commands stay documented and unrun without authorisation.

## Project Structure

```
packages/domain/src/                 → grouping, cadence windows, candidate identity, dismissal matching
packages/infra-db/migrations/        → dismissal SQL for Postgres and D1, if a new table is required
apps/api/src/                        → detection, accept, and dismiss behind the enrolled-session gate
apps/web/src/                        → Planning detection list, accept, and dismiss
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `recurrence_dismissal`: workspace id, actor user id, group key, amount minor units, currency, cadence, evidence transaction ids, created-at UTC
- detection candidates are derived at request time and are not stored as bills

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type RecurrenceHistoryRow = {
  id: string;
  postedOn: string;
  amountMinor: number;
  currency: string;
  kind: 'expense' | 'transfer' | 'card_payment';
  merchantId: string | null;
  payee: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
};

export function detectRecurringCandidates(
  rows: RecurrenceHistoryRow[],
): Array<{
  cadence: 'weekly' | 'monthly' | 'yearly';
  amountMinor: number;
  currency: string;
  evidenceIds: string[];
}> {
  // group, require 3 exact-amount posts, accept one cadence or fail closed
}
```

Rules:

- Parse and compare money as integer minor units. Do not persist `Number` floats.
- Detection never posts and never creates a bill.
- Accept writes through the existing planning bill create path.
- Fail closed when cadence is ambiguous or evidence is short of 3 matching posts.
- Never log payees, merchant names, bill names, notes, balances, or matching payloads.

## Testing Strategy

- Unit: merchant-then-payee grouping; transfer grouping by account pair; skip empty payee with no merchant; 3 exact monthly posts become a candidate; 2 posts do not; a varying amount does not; a missed month breaks the run; ambiguous cadence fails closed; reversed rows ignored; income ignored; dismissal hides the same evidence set and reappears after a new matching post; domain planning boundary
- API/integration: unauthenticated detection returns 401; signed-in without TOTP returns 403; detection does not change balances or bill count; accept creates a bill and leaves past posts unlinked; dismiss persists; a viewer can read candidates and cannot accept or dismiss; another member cannot read personal-workspace candidates; export includes dismissals; deletion removes them
- Component: empty detection state, on-demand run, candidate list, accept, dismiss, existing manual bill create still works
- E2E: enrolled user posts three matching LKR expenses, runs detection, accepts the candidate, sees the bill, and confirms the cash balance changed only because of the original postings; keyboard can run detection and accept; loan payoff stays later
- Accessibility: axe or equivalent on the detection list; WCAG 2.2 AA remains the target
- Docker: Compose path can detect and accept a synthetic LKR candidate against PostgreSQL
- Fixtures: synthetic books only. No sample suggestions in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; require 3 exact-amount posts; keep detection separate from posted balances; require user accept before creating a bill; leave past posts unlinked; require an enrolled TOTP session; honour workspace membership; persist dismissals; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: auto-scan after import; detecting income; allowing amount bands; auto-linking past posts; adding a detection library; deploying; adding a dependency whose licence is unclear
- Never: create a bill without user accept; post a journal because a candidate was found; auto-link a transfer or card payment; claim a subscription is unused; use floating-point currency arithmetic; invent an FX rate; treat UI hiding as access control; implement loan payoff, Monte Carlo, or report PDF or XLSX in this module; show fake financial data; mix sample suggestions into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can run detection on Planning and see a candidate only after at least 3 posted, non-reversed matching expenses, transfers, or card payments with the same exact amount and one weekly, monthly, or yearly cadence.
3. Detection writes no journal, creates no bill, and does not change any derived account balance.
4. Accepting a candidate creates an ordinary bill through the existing planning path. Past matching posts stay unlinked until the user links them. The new bill then participates in occurrences, reminders, cash-flow, and full safe-to-spend like a manually created bill.
5. Dismissing a candidate stores the dismissal. The same evidence set stays hidden. A later matching post can surface the candidate again.
6. A group with fewer than 3 matches, a varying amount, a missed period, or an ambiguous cadence is not suggested.
7. Recurring income is not suggested. An expense with no merchant and an empty payee is not suggested.
8. A viewer can read candidates and cannot accept or dismiss. Unauthenticated detection returns 401. A password-only session cannot detect, accept, or dismiss. One member cannot read another member's personal candidates.
9. Account export includes detection dismissals. Password-confirmed deletion removes them.
10. The signed-in Planning surface can run detection, accept, and dismiss. Empty books show an honest empty detection state. No fake suggestions appear. Manual bill create still works.
11. Dismissal SQL runs on PostgreSQL if a schema change is required. D1 migration SQL exists if a schema change is required, even though cloud deploy stays unrun.
12. Security model, privacy draft, feature checklist, README, and CHANGELOG describe user-approved recurrence detection and remaining later modules. C1 history detection can be marked present only after these criteria pass.
13. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record accept and dismiss without writing payees, merchant names, bill names, or balances into routine logs.
14. Loan payoff, long-term planning, report downloads, and hardening stay later.

## Out of Scope (Deferred)

- Detecting recurring income
- Amount bands for varying bills such as utilities
- Automatic scan after posts, imports, or migrations
- Auto-linking past posts when a candidate is accepted
- Auto-posting a due bill
- Unused-subscription claims
- Fortnightly, quarterly, or custom cadences
- Snowball and avalanche planners — `loan-payoff`
- Long-term scenarios and Monte Carlo — `long-term-planning`
- Report PDF and XLSX downloads — `report-downloads`
- Email or push reminders
- Production Cloudflare deploy
- Independent tested backups — `hardening`
- Translation files
- Sample suggestions in a real workspace

## Open Questions

None blocking if these assumptions are accepted: expenses, transfers, and card payments only; merchant-then-payee grouping; 3 exact-amount posts; weekly, monthly, and yearly only; accept creates a bill and leaves past posts unlinked; dismiss persists until evidence changes; detection is on demand; a transfer or card-payment candidate still becomes a bill that later affects cash-flow like any other bill; hardening stays last.
