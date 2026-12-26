# Spec: loan-payoff — V1

Status: approved  
Approved: 2026-12-26  
Module: `loan-payoff`  
Depends on: `planning`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Prior planning contract: `spec/SPEC-planning.md`

## Assumptions

1. This module owns snowball and avalanche payoff planners, stored credit-card payoff terms, and on-demand projection of both strategies. Loan create, each loan's stored schedule, loan-payment link, savings goals, bills, cash-flow, reminders, and full safe-to-spend stay in `planning`. Ledger posting and derived card balances stay in `ledger`. A planner run writes no journal, changes no remaining principal, rewrites no unpaid schedule row, and does not change cash-flow or safe-to-spend.
2. Planner queries follow the selected workspace and membership. Queries filter by workspace. UI hiding is not access control. A missing `X-Monvra-Workspace` header uses the personal workspace. One member cannot read another member's personal card terms or payoff figures. Planner routes require an enrolled TOTP session.
3. A new workspace starts with no card payoff terms. The module does not insert sample loans, sample cards, or sample terms. Empty books stay empty until the user creates a real loan or posts a real card balance.
4. V1 includes every non-archived planning loan whose remaining principal is greater than zero, plus every non-archived credit-card account whose derived posted liability is greater than zero. Paid-off loans, zero-balance cards, archived loans, and archived cards stay out. A planning loan and a card are separate debts. The planner does not merge them, even when the names match.
5. A card has no stored APR, minimum payment, or due date today. The user enters those terms for each included card. Terms persist on the workspace. Remaining principal for a card is the current derived posted card liability. A card with an outstanding balance and missing terms fails the run closed. Terms use the card's own currency. A minimum that does not cover the next month's interest fails closed.
6. One run uses one currency. If any included outstanding loan or card is not in the run currency, the run fails closed. The default run currency is the signed-in user's primary-currency preference. The planner does not convert currencies and does not invent an FX rate.
7. The user enters a monthly extra amount on Planning, including zero. Both snowball and avalanche are computed on demand from current remaining principals, stored loan rates and payments, stored card terms, and unpaid due dates. The extra amount and the chosen strategy are not stored.
8. Simulation honours calendar due dates. A loan's next due date is the earliest unpaid schedule row. A card's next due date is the stored card due date, then `nextDueDate` monthly. An overdue next due date is treated as today in the user's timezone, default Asia/Colombo. After a linked loan payment, simulated amounts start from the current remaining principal. Stored unpaid principal portions are not replayed when they no longer match that remaining principal. Due dates still come from the unpaid calendar.
9. On each due date, that debt pays its scheduled loan payment or card minimum. The current target also receives the monthly extra plus any rolled payment from a debt already paid off in this run. Extra and rollover apply on the current target's due date. Interest uses the existing monthly integer model: remaining principal times rate numerator, divided by rate denominator times 12, rounded half away from zero. Daily card compounding stays out.
10. Snowball orders by remaining principal ascending. Avalanche orders by interest rate descending. Ties break by the other strategy's key, then name, then id. After a debt is paid off, its payment rolls into the extra pool and the target is chosen again. A payment is capped at the amount that clears remaining principal plus that period's interest. The leftover remainder lands on the last payment.
11. A viewer can read a planner run and stored card terms. A viewer cannot save or change card terms. Saving terms requires a write role. Account export includes card payoff terms. Password-confirmed deletion removes them. Household deletion includes the card-term table. D1 SQL exists. No sample rows are inserted.
12. Money stays integer minor units. Logs never contain loan names, card names, balances, rates, or payoff payloads. The figures are informational calculations, not regulated advice.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, or create a paid service. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Long-term planning, report downloads, and hardening stay later.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Let the product owner compare snowball and avalanche payoff plans for real LKR loans and credit cards, including a monthly extra, without rewriting books or inventing card terms.

The user of this module is the product owner, running Monvra locally first. Success means they can create two LKR loans, store terms for an outstanding LKR card, enter a monthly extra, see both strategies with payoff dates and interest totals, and confirm remaining principals, unpaid schedules, cash-flow, and safe-to-spend stayed unchanged. A mixed-currency debt or a card with missing terms fails closed. No sample debts appear. C4 can be marked present for snowball and avalanche only after these criteria pass.

## Tech Stack

Accepted from research, planning, ledger, household, ADR-003, and ADR-004. No new hosted planning service and no amortisation library.

- Domain: host-independent snowball and avalanche simulation, calendar due-date walk, extra and rollover, and integer interest in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session and workspace gates
- Persistence: existing loan, loan-payment, and financial-account tables. A card-term table stores APR, minimum payment, and next due date. PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing Planning surface, with card-term entry, extra-amount input, and both strategy results
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Payoff stays a deterministic in-process calculation.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform, spreadsheet-import, third-party-migration, and recurrence-detect commands remain.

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
packages/domain/src/                 → snowball, avalanche, calendar walk, extra, rollover, integer interest
packages/infra-db/migrations/        → card payoff term SQL for Postgres and D1
apps/api/src/                        → planner run and card terms behind the enrolled-session gate
apps/web/src/                        → Planning payoff surface, card terms, extra amount, both strategies
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `card_payoff_term`: workspace id, financial account id, rate numerator and denominator, minimum payment minor units, currency, next due date, created-at UTC
- payoff plans are derived at request time and are not stored as schedules

Additive routes, named at implementation if the meaning stays the same:

- `GET /api/planning/payoff` with an extra-amount query
- `PUT /api/planning/payoff/cards/:accountId` to save card terms
- existing `/api/planning/loans` request shapes stay unchanged

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type PayoffDebt = {
  id: string;
  name: string;
  remainingPrincipalMinor: number;
  rateNumerator: number;
  rateDenominator: number;
  paymentMinor: number;
  nextDueOn: string;
  currency: string;
};

export function planPayoff(input: {
  strategy: 'snowball' | 'avalanche';
  extraMinor: number;
  todayOn: string;
  debts: PayoffDebt[];
}): {
  monthsToPayoff: number;
  totalInterestMinor: number;
  payoffOn: string;
} {
  // honour due dates, apply extra on the target due date, roll a finished payment
}
```

Rules:

- Parse and compare money as integer minor units. Do not persist `Number` floats.
- A planner run never posts, never changes remaining principal, and never rewrites a stored schedule.
- Fail closed when currencies mix, card terms are missing, or a payment does not cover interest.
- Never log loan names, card names, balances, rates, or payoff payloads.

## Testing Strategy

- Unit: snowball orders by remaining principal; avalanche orders by rate; extra lands on the target due date; a finished debt rolls its payment; calendar due dates stay distinct; overdue next due becomes today; leftover remainder lands on the last payment; mixed currencies fail closed; a card with missing terms fails closed; a payment that does not cover interest fails closed; integer interest matches existing loan schedule rounding; domain planning boundary
- API/integration: unauthenticated payoff returns 401; signed-in without TOTP returns 403; a run does not change remaining principal, bill count, or derived balances; card terms persist; a viewer can read a plan and cannot save terms; another member cannot read personal card terms; mixed-currency debts fail closed; export includes card terms; deletion removes them
- Component: empty payoff state, card-term form, extra amount, both strategy results, existing loan create and link still work
- E2E: enrolled user creates two LKR loans, stores terms for an outstanding LKR card, runs both strategies with an extra amount, and confirms cash and remaining principals changed only if a later posting or link happened; keyboard can save card terms and run the planner; long-term planning stays later
- Accessibility: axe or equivalent on the payoff surface; WCAG 2.2 AA remains the target
- Docker: Compose path can persist card terms and run a synthetic LKR payoff against PostgreSQL
- Fixtures: synthetic books only. No sample loans, cards, or terms in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep payoff separate from posted balances and stored schedules; require card terms before including an outstanding card; fail closed on mixed currencies; require an enrolled TOTP session; honour workspace membership; persist card terms; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: rewriting stored loan schedules; recording extra posted payments; converting mixed currencies; including a card with invented 0% interest; deploying; adding a dependency whose licence is unclear
- Never: post a journal because a plan was computed; change remaining principal from a planner run; invent an APR, minimum, due date, or FX rate; treat UI hiding as access control; implement Monte Carlo or report PDF or XLSX in this module; show fake financial data; mix sample debts into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can enter a monthly extra, including zero, and see both snowball and avalanche plans for outstanding planning loans and outstanding credit cards in one currency.
3. A planner run writes no journal, changes no remaining principal, rewrites no unpaid schedule row, and does not change cash-flow or full safe-to-spend.
4. Snowball orders by remaining principal. Avalanche orders by interest rate. Extra and rolled payments apply on the current target's due date.
5. An outstanding card is included only after the user stores APR, minimum payment, and next due date. Remaining principal for that card is the derived posted liability. Missing terms fail closed.
6. Mixed-currency outstanding debts fail the run closed. The planner does not invent an FX rate.
7. Simulation honours each debt's calendar due dates. An overdue next due date is treated as today.
8. A viewer can read a plan and stored card terms, and cannot save terms. Unauthenticated payoff returns 401. A password-only session cannot read or write payoff data. One member cannot read another member's personal card terms.
9. Account export includes card payoff terms. Password-confirmed deletion removes them.
10. The signed-in Planning surface can save card terms, enter an extra amount, and read both strategies. Empty books show an honest empty payoff state. Existing loan create and payment link still work. No fake debts appear.
11. Card-term SQL runs on PostgreSQL. D1 migration SQL exists, even though cloud deploy stays unrun.
12. Security model, privacy draft, feature checklist, README, and CHANGELOG describe snowball and avalanche planners and remaining later modules. C4 snowball and avalanche can be marked present only after these criteria pass.
13. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record card-term saves without writing loan names, card names, balances, or rates into routine logs.
14. Long-term planning, report downloads, and hardening stay later.

## Out of Scope (Deferred)

- Rewriting stored loan schedules to match a chosen plan
- Recording extra posted loan or card payments beyond the existing link path
- Converting mixed-currency debts into one planning currency
- Daily card compounding, promotional rates, or balance-transfer offers
- Auto-creating a planning loan from a credit-card account
- Mortgage, vehicle, or other general liability tracking — excluded D1
- Long-term scenarios and Monte Carlo — `long-term-planning`
- Report PDF and XLSX downloads — `report-downloads`
- Email or push payoff reminders
- Production Cloudflare deploy
- Independent tested backups — `hardening`
- Translation files
- Sample debts or sample card terms in a real workspace

## Open Questions

None blocking if these assumptions are accepted: planning loans plus outstanding credit cards; user-entered persisted card terms; one currency per run; projection only; on-demand extra; calendar due dates; extra on the target due date; existing monthly integer interest; long-term planning stays later.
