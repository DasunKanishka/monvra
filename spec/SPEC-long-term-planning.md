# Spec: long-term-planning — V1

Status: approved  
Approved: 2026-12-26  
Module: `long-term-planning`  
Depends on: `planning`, `ledger`, `fx`  
Intent: `docs/intent/monvra.md`  
Module intent: `docs/intent/long-term-planning.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Prior planning contract: `spec/SPEC-planning.md`  
Prior payoff contract: `spec/SPEC-loan-payoff.md`  
Prior investments contract: `spec/SPEC-investments.md`

## Assumptions

1. This module owns named goal and retirement scenarios, persisted scenario inputs, a browser-side seeded Monte Carlo, 10th/50th/90th percentile results, optional historical fill of return and volatility from stored prices, and calculated 10th-percentile plan-gap suggestions. Bills, 12-month cash-flow, savings goals, loan schedules, card payoff terms, snowball and avalanche, ledger posting, investment lots, and FX rate entry stay in their own modules. A scenario save or run writes no journal, changes no remaining principal, rewrites no unpaid schedule row, and does not change cash-flow or safe-to-spend.
2. Scenario queries follow the selected workspace and membership. Queries filter by workspace. UI hiding is not access control. A missing `X-Monvra-Workspace` header uses the personal workspace. One member cannot read another member's personal scenarios. Scenario routes require an enrolled TOTP session. A viewer can read scenarios and run results. A viewer cannot save or change a scenario. Saving requires a write role.
3. A new workspace starts with no scenarios. The module does not insert sample scenarios, sample returns, or sample holdings. Empty books stay empty until the user has real posted balances or holdings and then saves a real scenario.
4. The starting pot is current derived cash and bank balances plus valued investment holdings. Settlement cash already in a linked cash or bank account is not added again. Credit-card liability is not treated as spendable cash and is not subtracted from the starting pot. A holding with no stored price on or before the run date is listed as unvalued and omitted from the pot. It is not valued at cost. Property, vehicles, and other D1 assets stay out. Unvalued holdings do not by themselves fail the run; the result states that the pot excludes them.
5. Posted income and spending use the last 12 complete calendar months in the user's timezone, default Asia/Colombo. The incomplete current month stays out. If fewer than 3 complete months of posted history exist, the averages stay unavailable and the run fails closed until the user enters overrides. Transfers, credit-card payments, opening balances, reversed rows, and `excludedFromReport` rows stay out of income and spending. The user may override monthly income, monthly spending, or both for that scenario only. Overrides do not rewrite books.
6. One run converts included amounts into the run currency with stored rates. The default run currency is the signed-in user's primary-currency preference. Posted cash uses the journal FX snapshot. A current foreign-currency cash or bank balance uses the latest user-entered FX rate on or before the run date. A holding uses the latest stored price on or before the run date, then the latest user-entered FX rate on or before that date when the quote currency differs. A missing snapshot, price needed for conversion, or FX rate leaves that amount unconverted and fails the run closed. The module does not invent 1:1 or today's rate.
7. A goal scenario stores a name, target amount, and target date. Success on a shown percentile means the pot on the target date is at least the target amount. A retirement scenario stores a name, retirement date, monthly spending after that date, optional monthly retirement income, and a plan-until date. If retirement income is omitted, it is zero. Before the retirement date, the path uses the scenario's pre-retirement monthly income and spending. On and after the retirement date, it uses retirement income and retirement spending. Success on a shown percentile means the pot stays at or above zero through the plan-until date. A missing target date, retirement date, or plan-until date fails closed. An end date more than 50 years from today in the user's timezone fails closed.
8. Expected annual return, volatility, and inflation are required scenario inputs in integer basis points. The user may ask Monvra to fill return and volatility from stored price history of current valued holdings. Filled figures are labelled as past performance of recorded holdings, not expected future return. If that history cannot produce the figures, the fill stays unavailable and the user must enter them. Inflation is never filled from security prices. The user can overwrite every filled figure. Blank required assumptions fail the run closed. The module does not invent a default return, a CSE forecast, or a market view.
9. One annual return and volatility apply to the whole pot after each month's cash flows. V1 does not model a separate cash yield or asset allocation. Monthly income and spending inflate once each year by the entered inflation rate. Debt payments follow stored schedules and card terms and do not inflate. A goal target inflates to the target date. Outstanding planning loans with remaining principal and outstanding credit cards reduce the path as scheduled payments, using unpaid loan due dates and stored card payoff terms. Remaining principal is not also subtracted from the starting pot. A card with an outstanding balance and missing payoff terms fails closed.
10. Named scenarios persist on the workspace: kind, outcome fields, overrides, return, volatility, inflation, and last seed. Path results are derived and not stored as balances. A rerun with the same seed, path count, and unchanged inputs reproduces the same percentiles. The user may enter a seed or accept a generated integer seed that is then stored. V1 uses 1,000 monthly paths. Account export includes scenarios. Password-confirmed deletion removes them. Household deletion includes the scenario table. D1 SQL exists. No sample rows are inserted.
11. Monte Carlo runs in the browser. The API returns the authorised snapshot and persisted scenario. The Worker does not run the 1,000 paths. Domain rules stay host-independent so tests and the browser use the same simulation. Money stays integer minor units. The random source is a documented seeded generator. Logs never contain scenario names, balances, holdings, rates, or simulation payloads. Results are labelled as simulations, not guarantees and not advice.
12. Calculated suggestions aim at the 10th percentile. They report the extra monthly contribution, income increase, or named spend reduction that would make that path meet the goal or keep the retirement pot at or above zero through the plan-until date. Named spend uses posted category totals from the same 12-month window. Suggestions write no journal and do not change books. They do not recommend securities, allocations, or trades.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, scrape CSE or CBSL, or create a paid AI or market-data service. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Report downloads and hardening stay later. Generative answers stay unavailable.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Let the product owner test a named goal or retirement plan against real books, see reproducible 10th/50th/90th percentile paths, and read calculated changes that would fund the 10th percentile, without rewriting the ledger or pretending to be an investment advisor.

The user of this module is the product owner, running Monvra locally first. Success means they can save an LKR goal scenario and an LKR retirement scenario from posted cash, valued holdings, 12-month income and spending, and scheduled debt payments; rerun the same seed and see the same percentiles; overwrite return, volatility, inflation, income, or spending; read 10th-percentile suggestions; and confirm books, cash-flow, and safe-to-spend stayed unchanged. A missing FX rate, missing required assumption, missing card terms, or end date beyond 50 years fails closed. No sample scenarios appear. C3 can be marked present only after these criteria pass.

## Tech Stack

Accepted from research, planning, ledger, fx, investments, household, loan-payoff, ADR-003, ADR-004, and ADR-006. No new hosted planning, market-data, or AI service. No Monte Carlo library unless a later approved change verifies an AGPL-compatible package.

- Domain: host-independent scenario validation, pot assembly rules, inflation, seeded monthly paths, percentiles, historical return and volatility fill, and 10th-percentile suggestions in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session and workspace gates. Snapshot and persistence only. No Worker-side 1,000-path run
- Persistence: existing ledger, planning, loan, card-term, investment, price, and FX tables. A scenario table stores inputs and seed. PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing Planning surface, with scenario create and edit, assumption fill and overwrite, seed, percentile results, unvalued holdings, and calculated suggestions
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Heavy simulation stays in the browser so a future Worker stays inside Free CPU limits.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform, spreadsheet-import, third-party-migration, recurrence-detect, and loan-payoff commands remain.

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
packages/domain/src/                 → scenario rules, pot, inflation, seeded paths, percentiles, historical fill, suggestions
packages/infra-db/migrations/        → scenario SQL for Postgres and D1
apps/api/src/                        → scenario persistence and run snapshot behind the enrolled-session gate
apps/web/src/                        → Planning long-term surface and browser-side Monte Carlo
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `long_term_scenario`: workspace id, name, kind (`goal` \| `retirement`), run currency, target amount minor units, target date, retirement date, retirement spending minor units, retirement income minor units, plan-until date, monthly income override minor units, monthly spending override minor units, return basis points, volatility basis points, inflation basis points, seed, created-at UTC, updated-at UTC
- run snapshots, percentile paths, and suggestions are derived and are not stored as posted balances

Additive routes, named at implementation if the meaning stays the same:

- `GET /api/planning/scenarios`
- `POST /api/planning/scenarios`
- `PUT /api/planning/scenarios/:id`
- `GET /api/planning/scenarios/:id/snapshot`
- existing planning, payoff, cash-flow, and safe-to-spend request shapes stay unchanged

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type LongTermScenarioKind = 'goal' | 'retirement';

export type SeededPathInput = {
  seed: number;
  pathCount: 1000;
  startPotMinor: number;
  monthlyIncomeMinor: number;
  monthlySpendingMinor: number;
  returnBps: number;
  volatilityBps: number;
  inflationBps: number;
};

export function percentilePaths(input: SeededPathInput): {
  p10Minor: number[];
  p50Minor: number[];
  p90Minor: number[];
} {
  // same seed and inputs reproduce the same monthly integer pots
}
```

Rules:

- Parse and compare money as integer minor units. Keep rates, volatility, and inflation in integer basis points. Do not persist `Number` floats as money.
- A scenario save or run never posts, never changes remaining principal, and never rewrites a stored schedule.
- Fail closed when a required FX rate is missing, a required assumption is blank, card terms are missing, posted averages are unavailable and not overridden, or an end date is more than 50 years away.
- Label historical fill as past performance. Label results as simulations, not guarantees.
- Never log scenario names, balances, holdings, rates, or simulation payloads.

## Testing Strategy

- Unit: starting pot adds cash, bank, and valued holdings and does not double-count settlement cash; unvalued holdings are omitted and listed; missing FX fails closed; 12-month averages ignore the current month, transfers, card payments, and reversed rows; fewer than 3 complete months fails closed without overrides; goal success compares the target-date pot with the inflated target; retirement success requires a non-negative pot through plan-until; omitted retirement income is zero; debt payments follow schedules and do not subtract remaining principal from the start pot; missing card terms fail closed; the same seed reproduces the same percentiles; historical fill stays unavailable without enough stored history; suggestions target the 10th percentile; a 50-year cap fails closed; domain planning boundary
- API/integration: unauthenticated scenario routes return 401; signed-in without TOTP returns 403; save and snapshot write no journal and do not change cash-flow or safe-to-spend; a viewer can read and cannot save; another member cannot read personal scenarios; export includes scenarios; deletion removes them
- Component: empty long-term state on Planning, goal and retirement forms, historical-fill label, overwrite, seed, 10th/50th/90th results, unvalued holdings, calculated suggestions, existing cash-flow and payoff still work
- E2E: enrolled user with synthetic LKR cash, a valued holding, posted income and spending, and a loan saves a goal scenario, runs it, reruns the same seed, sees the same percentiles, overwrites spending, and confirms cash, holdings, remaining principal, cash-flow, and safe-to-spend changed only if a later posting happened; keyboard can save and run a scenario; report PDF and XLSX stay later
- Accessibility: axe or equivalent on the long-term Planning surface; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a scenario and return a synthetic LKR snapshot against PostgreSQL
- Fixtures: synthetic books only. No sample scenarios in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep scenarios separate from posted balances; run Monte Carlo in the browser; require stored FX; fail closed on missing assumptions; label simulations and historical fill honestly; require an enrolled TOTP session; honour workspace membership; persist scenario inputs and seed; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: running 1,000 paths on the Worker; converting with an invented rate; filling inflation from security prices; applying one return only to holdings; changing the 1,000-path count; deploying; adding a dependency whose licence is unclear
- Never: post a journal because a scenario was saved or run; invent an FX rate, price, return, or inflation figure; scrape CSE or CBSL; present calculated or historical figures as generative AI or regulated advice; treat UI hiding as access control; implement generated prose, report PDF or XLSX, or D1 assets in this module; show fake financial data; mix sample scenarios into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can save a named goal scenario and a named retirement scenario on Planning, including required return, volatility, inflation, and end dates.
3. A save or run writes no journal, changes no remaining principal, rewrites no unpaid schedule row, and does not change cash-flow or full safe-to-spend.
4. The starting pot is derived cash and bank balances plus valued holdings. Unvalued holdings are listed and omitted. Settlement cash is not counted twice.
5. Posted income and spending use the last 12 complete months. Overrides change only that scenario. Fewer than 3 complete months fails closed until overrides exist.
6. Mixed currencies convert with stored FX. A missing rate fails closed. The module does not invent a rate.
7. Outstanding loans and cards reduce the path as scheduled payments. Missing card terms fail closed. Remaining principal is not also subtracted from the starting pot.
8. The browser runs 1,000 monthly paths. The same seed and unchanged inputs reproduce the same 10th/50th/90th results. An end date more than 50 years from today fails closed.
9. Historical fill of return and volatility is labelled as past performance and can be overwritten. Inflation is user-entered. Blank required assumptions fail closed.
10. Calculated suggestions aim at the 10th percentile and stay labelled calculated. They write no journal.
11. A viewer can read scenarios and results, and cannot save. Unauthenticated scenario routes return 401. A password-only session cannot read or write scenarios. One member cannot read another member's personal scenarios.
12. Account export includes scenarios. Password-confirmed deletion removes them.
13. Empty books show an honest empty long-term state. Existing Planning cash-flow, goals, loans, and payoff still work. No fake scenarios appear.
14. Scenario SQL runs on PostgreSQL. D1 migration SQL exists, even though cloud deploy stays unrun.
15. Security model, privacy draft, feature checklist, README, and CHANGELOG describe long-term scenarios and remaining later modules. C3 can be marked present only after these criteria pass.
16. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record scenario saves without writing scenario names, balances, holdings, or rates into routine logs.
17. Report downloads and hardening stay later. Generative answers stay unavailable.

## Out of Scope (Deferred)

- Generated prose, user-supplied model keys, and an app-wide financial agent — generative answers stay out of this remaining sequence
- Investment-advisor claims, security recommendations, and trade suggestions — analysis stays informational
- Live CSE prices, CSE index series, CBSL scrapes, and market-news research — licence or reuse rights unverified
- Filling inflation from security prices
- Separate cash yield or asset-allocation modelling
- Auto-creating a scenario from an existing savings goal
- Subtracting remaining loan principal from the starting pot
- D1 property, vehicle, or general asset and liability tracking
- Report PDF and XLSX downloads — `report-downloads`
- Production Cloudflare deploy
- Independent tested backups — `hardening`
- Translation files
- Sample scenarios in a real workspace

## Open Questions

None blocking if these assumptions are accepted: browser-side 1,000-path Monte Carlo; persisted scenario inputs and seed; cash, bank, and valued holdings as the pot; 12-month posted averages with overrides; stored FX conversion; scheduled debt payments; user-entered or historically filled return and volatility; user-entered inflation; 10th-percentile calculated suggestions; 50-year cap; generative AI and advisor claims stay out.
