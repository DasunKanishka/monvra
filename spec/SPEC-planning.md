# Spec: planning — V1

Status: approved  
Approved: 2026-12-24  
Module: `planning`  
Depends on: `ledger`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns recurring bills and subscriptions, short-term cash-flow projections, savings goals, loan schedules, in-app due reminders, and full safe-to-spend. Ledger posting, envelopes, tags, reports, investments, business invoices, household sharing, and email delivery stay in their own modules. A scheduled item, goal, or loan never writes a journal by itself and never changes a derived account balance.
2. Planning records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Tables keep a user owner now and must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts with no bills, goals, loans, or forecast assumptions. The module does not insert sample schedules or sample debts. Empty books stay empty until the user enters real commitments.
4. Money stays integer minor units. Planning figures use one planning currency, defaulting to the user's primary-currency preference. Posted amounts keep their original currency. Conversion into the planning currency uses the FX snapshot stored on the journal. A missing snapshot fails closed for that amount: it is listed as unconverted and is not invented at 1:1 or today's rate.
5. V1 recurrence is user-entered. The user chooses weekly, monthly, or yearly, an expected amount, a next due date, and an optional linked expense category and source account. Automatic detection of subscriptions from history waits. A due occurrence stays unpaid until the user links a posted transaction or marks it skipped. Linking does not create a posting.
6. Paying a bill, funding a goal, or paying a loan is an ordinary ledger post or a link to an already posted row. Transfers and credit-card payments are not bill payments unless the user explicitly links that posted row. Reversed rows do not count as paid.
7. Savings goals store a target amount, optional target date, and a planned contribution for the current period. Progress is the sum of linked posted contributions. Reserving a planned contribution does not move bank money. A contribution that actually moves money is a ledger transfer or posting the user makes.
8. A loan stores principal, remaining principal, an interest rate as an integer ratio, a payment amount, a next due date, and a generated schedule. Recording a payment links to a posted ledger transaction and reduces remaining principal by the principal portion. Amortisation uses integer minor units; any leftover remainder lands on the final payment. Property, vehicle, and other general assets stay out. This is C4 loan tracking, not D1.
9. Short-term cash-flow covers up to 12 months from today in the user's timezone, default Asia/Colombo. The projection starts from current derived cash and bank balances, then applies unpaid scheduled items. Credit-card liability is shown separately and is not treated as spendable cash. Actual posted balances and projected balances stay distinct. A what-if change edits the projection only.
10. Full safe-to-spend extends the budgeting figure. It lists every term and subtracts unpaid bills due in the horizon, loan payments due in the horizon, and planned savings-goal contributions for the horizon. The default horizon is the current open budget period, or the current calendar month when no period is open. A commitment already covered by a linked envelope's reserved available amount is not subtracted twice; only the uncovered remainder is subtracted. The calculation lives in the domain package.
11. Reminders are in-app only: a bill, goal contribution, or loan payment due within 7 days, and an overdue unpaid occurrence. Email and push stay out until a sending domain is authorised.
12. The signed-in shell can open Planning. Reports stay unavailable. Investments and business stay unopened.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, or create a paid service. Work stays on `develop`. `master` stays protected.
14. Pilot recurring cost stays USD 0 / LKR 0. Planning endpoints require an enrolled TOTP session. Account export includes this user's bills, occurrences, goals, loans, and loan payments. Password-confirmed deletion removes them. Routine logs do not contain payees, notes, balances, bill names, goal names, or loan names.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy way to see upcoming commitments before reports exist: record recurring bills, savings goals, and loans; project cash for up to 12 months without rewriting posted books; and read a full safe-to-spend figure that subtracts those commitments without double-counting envelope reserves.

The user of this module is the product owner, running Monvra locally first. Success means they can enter real LKR bills, goals, and loans, match a posted payment, see projected cash stay separate from posted balances, export and delete those planning records with the account, and still see an honest unavailable state for reports. No sample schedules appear. A3, C1, C2, and C4 can be marked present only after these criteria pass. C3 stays not started.

## Tech Stack

Accepted from research, ledger, budgeting, ADR-003, and ADR-004. No new hosted planning service.

- Domain: host-independent recurrence, occurrence, cash-flow, goal, loan amortisation, reminder, and full safe-to-spend rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger and budget routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Heavy 12-month projection stays a deterministic query or in-process calculation; it does not require a paid job runner.

## Commands

Existing identity, FX, ledger, import-export, and budgeting commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → recurrence, cash-flow, goal, loan, reminder, and safe-to-spend rules
packages/infra-db/migrations/        → planning SQL for Postgres and D1
apps/api/src/                        → planning routes behind the enrolled-session gate
apps/web/src/                        → bills, cash-flow, goals, loans, and full safe-to-spend surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `recurring_bill`: owner user id, name, expected amount minor units, currency, cadence (`weekly` \| `monthly` \| `yearly`), next due date, optional expense category id, optional source account id, optional envelope id, archived flag
- `bill_occurrence`: owner user id, bill id, due date, expected amount minor units, status (`unpaid` \| `paid` \| `skipped`), optional linked transaction id
- `savings_goal`: owner user id, name, target amount minor units, currency, optional target date, planned contribution minor units, optional linked envelope id, archived flag
- `goal_contribution`: owner user id, goal id, optional linked transaction id, amount minor units, currency
- `loan`: owner user id, name, principal minor units, remaining principal minor units, rate numerator and denominator, payment amount minor units, currency, next due date, optional envelope id, archived flag
- `loan_payment`: owner user id, loan id, due date, payment minor units, principal portion minor units, interest portion minor units, status (`unpaid` \| `paid` \| `skipped`), optional linked transaction id
- cash-flow projection rows are derived, not stored as posted balances

A scheduled item is not a posted transaction. Linking a posted row records that the commitment was met.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type FullSafeToSpendInput = {
  unallocatedMinor: number;
  reservedMinor: number;
  unpaidBillsMinor: number;
  loanPaymentsDueMinor: number;
  goalContributionsMinor: number;
  coveredByEnvelopeMinor: number;
};

export function fullSafeToSpend(input: FullSafeToSpendInput): number {
  // planning commitments = unpaid bills + loan payments + goal contributions
  //   - amounts already reserved in linked envelopes
  // safe-to-spend = unallocated + reserved - planning commitments
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Do not persist `Number` floats.
- Creating, skipping, or projecting a commitment writes no journal.
- Fail closed when a foreign-currency posted amount has no stored FX snapshot for conversion into the planning currency.
- Do not mix projected balances into posted balances.
- Do not subtract the same commitment once as an envelope reserve and again as a planning commitment.
- Never log payees, notes, balances, bill names, goal names, or loan names.
- Reports stay unavailable after planning ships.

## Testing Strategy

- Unit: recurrence dates in Asia/Colombo; unpaid occurrence stays unpaid until linked or skipped; linking writes no journal; cash-flow starts from derived cash and bank balances and does not mutate them; card liability is not spendable cash; goal progress uses linked posted contributions; loan amortisation uses integer minor units and puts the remainder on the last payment; full safe-to-spend lists every term and does not double-count envelope reserves; missing FX snapshot fails closed; domain planning boundary
- API/integration: unauthenticated planning requests return 401; signed-in without TOTP returns 403; create bill, goal, and loan; another user cannot read these rows; linking a posted payment does not change balances by itself; export includes planning records; deletion removes them
- Component: empty planning state, bill create, due and overdue in-app reminder, goal progress, loan remaining principal, 12-month projection with actual and projected columns, full safe-to-spend terms, reports still unavailable
- E2E: enrolled user posts an LKR expense, creates a monthly bill, links the posted row, sees the occurrence paid, confirms the cash balance changed only because of the posting, and reads full safe-to-spend; keyboard can create a bill; reports remain unavailable
- Accessibility: axe or equivalent on planning screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a bill, a goal, and a loan against PostgreSQL
- Fixtures: synthetic books only. No sample schedules in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep scheduled items separate from posted balances; derive paid status from linked posted rows or an explicit skip; require an enrolled TOTP session; filter planning rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: auto-posting a due bill; detecting subscriptions from history; changing a loan rate after payments exist; storing sample schedules; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`
- Never: post a journal because a bill became due; use floating-point currency arithmetic; invent an FX rate; treat a projection as a posted balance; double-count an envelope reserve and a linked commitment; treat UI hiding as access control; implement Monte Carlo, reports, investments, business invoices, households, or API keys in this module; show fake financial data; mix sample schedules into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create a weekly, monthly, or yearly bill with an expected integer amount and next due date, including an optional expense category and source account.
3. Creating, skipping, or projecting a bill, goal, or loan writes no journal and does not change any derived account balance.
4. An occurrence stays unpaid until the user links a posted, non-reversed transaction or marks it skipped. A reversed linked row returns the occurrence to unpaid.
5. An enrolled user can create a savings goal with a target and planned contribution, link a posted contribution, and see progress. Reserving the planned contribution does not move bank money.
6. An enrolled user can create a loan with principal, integer-ratio rate, payment amount, and next due date, see a generated schedule, and link a posted payment that reduces remaining principal by the principal portion.
7. Cash-flow for up to 12 months starts from current derived cash and bank balances, applies unpaid scheduled items, keeps actual and projected balances distinct, and does not treat credit-card liability as spendable cash.
8. Full safe-to-spend lists every term, subtracts unpaid bills, loan payments due, and planned goal contributions for the horizon, and does not subtract an amount already reserved in a linked envelope.
9. A foreign-currency posted amount converts into the planning currency only with the stored FX snapshot. A missing snapshot leaves that amount unconverted and visible. The app does not invent a rate.
10. Due-within-7-days and overdue unpaid occurrences show in-app reminders. No email or push is sent.
11. Unauthenticated planning requests fail closed. A password-only or otherwise unverified session cannot read or write planning records. One user cannot read another user's bills, goals, or loans.
12. Account export includes bills, occurrences, goals, contributions, loans, and loan payments. Password-confirmed deletion removes those records.
13. The signed-in shell can open the planning surface. Reports remain unavailable. Empty books show an honest empty planning state. No fake balances or sample schedules appear.
14. Planning migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
15. Security model, privacy draft, feature checklist, README, and CHANGELOG describe planning, owner-scoped commitments, and remaining unavailable modules. A3, C1, C2, and C4 can be marked present only after these criteria pass. C3 stays not started.
16. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record bill, goal, loan, link, and skip changes without writing payees, notes, balances, or commitment names into routine logs.

## Out of Scope (Deferred)

- Detecting recurring bills or subscriptions from posted history
- Auto-posting a due bill, goal contribution, or loan payment
- Long-term planning, retirement scenarios, and Monte Carlo simulations — C3
- Email or push reminders
- Snowball and avalanche payoff planners beyond listing each loan's own schedule
- Merchant normalisation — `intelligence`
- Charts and downloadable reports — `reporting`
- Household shared goals — `household`
- Investment lots and portfolio performance — `investments`
- Business invoices — `business`
- General asset and liability tracking — excluded D1
- Production Cloudflare deploy
- Conflict-free offline planning edits across devices or household members

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: manual recurrence, no auto-post, 12-month cash-flow, savings goals, loan schedules, full safe-to-spend without double-counting envelope reserves, in-app reminders, and C3 deferred.
