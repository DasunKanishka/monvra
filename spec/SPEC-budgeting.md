# Spec: budgeting — V1

Status: approved  
Approved: 2026-12-24  
Module: `budgeting`  
Depends on: `ledger`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns budget periods, envelopes, category budget amounts, envelope allocations and transfers, rollover, tags, watchlists, in-app budget alerts, and a bounded safe-to-spend figure. Posting categories stay in `ledger`. Recurring bills, loans, savings goals, forecasts, merchant normalisation, charts, households, and API keys belong to later modules. Allocating money to an envelope writes no journal and does not change a derived account balance.
2. Budget records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Tables keep a user owner now and must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts with no envelopes, allocations, tags, or watchlists. The module does not insert sample budgets or sample spending. Empty books stay empty until the user creates a period and allocates real amounts.
4. Money stays integer minor units. A budget period has one budget currency, defaulting to the user's primary-currency preference. Posted amounts keep their original currency. Budget spent and income figures convert into the budget currency using the FX snapshot stored on the journal. A missing snapshot fails closed for that amount: it is listed as unconverted and is not invented at 1:1 or today's rate.
5. V1 unifies envelopes and category budgets: an envelope may map to one expense posting category. A mapped envelope is that category's period limit. An unmapped envelope is allowed. Income categories are not budgeted. Posted income that is not a transfer and not excluded from budget increases funds available to allocate. Transfers and credit-card payments are not income or expense and do not count as budget spend.
6. Spent for a mapped envelope is the sum of posted, non-reversed expense split or category amounts in that category during the period, minus refunds, converted into the budget currency. Transactions marked `excludedFromBudget` are omitted. Uncategorised expense still reduces available funds and is shown as uncategorised spend.
7. Rollover is per envelope. The user chooses `none`, `positive`, or `positive_and_negative`. The default is `none`. A past period's allocations and rollover stay reconstructable from stored period rows. Changing the current period does not rewrite a closed period.
8. Budget periods are monthly by default in the user's timezone, default Asia/Colombo. A custom inclusive start and end date is allowed. Periods for one user do not overlap.
9. V1 safe-to-spend is a deterministic, explained figure for the current period: funds available to allocate, minus amounts still reserved in envelopes, with every term listed. Recurring bills, loan payments, savings goals, and forecasts are not subtracted. The screen states that those commitments wait for `planning`. The calculation lives in the domain package, not in UI components.
10. Tags are many-to-many with posted transactions. A watchlist is a saved filter over tags and categories, and may match a raw payee string. Merchant normalisation waits for `intelligence`. An optional tag period amount is allowed. Alerts are in-app only: negative envelope remaining, and a watchlist or tag total that exceeds its optional amount. Email and push alerts are out of V1.
11. The signed-in transaction surface can set `excludedFromBudget` on a posted transaction so budgeting can honour the ledger flag that already exists. Reports stay unavailable.
12. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, or create a paid service. Work stays on `develop`. `master` stays protected.
13. Pilot recurring cost stays USD 0 / LKR 0. Budget endpoints require an enrolled TOTP session. Account export includes this user's budget, tag, and watchlist records. Password-confirmed deletion removes them. Routine logs do not contain payees, notes, balances, allocation amounts, or tag names.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy way to assign posted money before planning or reports exist: open a budget period, create envelopes, allocate integer amounts without moving bank balances, see spent and remaining figures derived from the ledger, carry or drop leftover amounts by choice, tag and watch spending, and read a safe-to-spend figure whose terms are visible.

The user of this module is the product owner, running Monvra locally first. Success means they can budget LKR spending from real posted transactions, keep envelope available amounts distinct from account balances, honour excluded and reversed rows, export and delete those budget records with the account, and still see an honest unavailable state for reports. No sample budgets appear. A3 stays incomplete while bills, loans, and savings goals remain in `planning`.

## Tech Stack

Accepted from research, ledger, ADR-003, and ADR-004. No new hosted budgeting service.

- Domain: host-independent period, envelope, allocation, rollover, spent, tag, watchlist, and safe-to-spend rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library. Application dependencies must remain compatible with `AGPL-3.0-or-later`.

## Commands

Existing identity, FX, ledger, and import-export commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → period, envelope, allocation, rollover, spent, and safe-to-spend rules
packages/infra-db/migrations/        → budgeting SQL for Postgres and D1
apps/api/src/                        → budget, tag, and watchlist routes behind the enrolled-session gate
apps/web/src/                        → budget period, envelope, tag, and watchlist surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `budget_period`: owner user id, start date, end date, budget currency, status (`open` \| `closed`), created-at UTC
- `envelope`: owner user id, name, optional mapped expense category id, rollover mode (`none` \| `positive` \| `positive_and_negative`), archived flag
- `budget_allocation`: owner user id, period id, envelope id, allocated minor units, rollover in minor units, currency
- `envelope_transfer`: owner user id, period id, from envelope id, to envelope id, amount minor units, currency
- `tag`: owner user id, name
- `transaction_tag`: transaction id, tag id
- `watchlist`: owner user id, name, optional tag id, optional category id, optional raw payee match, optional period amount minor units and currency
- ledger tables already store posted transactions, splits, categories, FX snapshots, and `excludedFromBudget`

Envelope available amount is derived: allocation plus rollover in, minus envelope transfers out, plus envelope transfers in, minus spent. It is not a stored bank balance.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type EnvelopeBalance = {
  allocatedMinor: number;
  rolloverMinor: number;
  spentMinor: number;
  availableMinor: number;
  currency: string;
};

export function envelopeAvailable(input: EnvelopeBalance): number {
  // available = allocated + rollover - spent, in integer minor units
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Do not persist `Number` floats.
- Allocating, moving, or rolling envelope amounts writes no journal.
- Fail closed when a foreign-currency posted amount has no stored FX snapshot for conversion into the budget currency.
- Transfers, card payments, reversed rows, and `excludedFromBudget` rows do not count as spent.
- Never log payees, notes, balances, allocation amounts, or tag names.
- Reports stay unavailable after budgeting ships.

## Testing Strategy

- Unit: allocation does not change a derived account balance; spent uses integer minor units; transfer and card payment are not spent; refund reduces spent; excluded and reversed rows are omitted; rollover modes; missing FX snapshot fails closed; safe-to-spend terms do not double-count; domain budget boundary
- API/integration: unauthenticated budget requests return 401; signed-in without TOTP returns 403; create period and envelope; allocate and transfer between envelopes; another user cannot read these rows; export includes budget records; deletion removes them
- Component: empty budget state, period create, envelope allocate, remaining and overspend, tag assign, watchlist filter, excluded-from-budget toggle, reports still unavailable
- E2E: enrolled user posts an LKR expense, allocates an envelope mapped to that category, sees spent and remaining, moves an amount to another envelope, and confirms the cash balance is unchanged; keyboard can complete allocation; reports remain unavailable
- Accessibility: axe or equivalent on budget screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a period, an allocation, and derived spent against PostgreSQL
- Fixtures: synthetic books only. No sample budgets in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep budget allocations separate from bank balances; derive spent from posted ledger rows; honour `excludedFromBudget`; require an enrolled TOTP session; filter budget rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: changing the budget currency of a period that already has allocations; overlapping periods; storing sample budgets; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`
- Never: post a journal because money was allocated; use floating-point currency arithmetic; invent an FX rate; count a transfer as spend; rewrite a closed period in place; treat UI hiding as access control; implement recurring bills, loans, savings goals, reports, households, or API keys in this module; show fake financial data; mix sample budgets into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create a monthly or custom budget period in one catalogue currency and create envelopes, including an envelope mapped to an existing expense category.
3. Allocating or transferring envelope amounts uses integer minor units and does not change any derived account balance.
4. Spent and remaining figures come from posted, non-reversed ledger rows in the period. Transfers and card payments are not spent. A refund reduces spent. `excludedFromBudget` rows are omitted. Split lines count against their categories.
5. A foreign-currency posted amount converts into the budget currency only with the stored FX snapshot. A missing snapshot leaves that amount unconverted and visible. The app does not invent a rate.
6. Rollover follows the envelope's chosen mode. A closed period remains reconstructable after the next period opens.
7. Funds available to allocate equal posted income in the period, converted into the budget currency, minus allocations. Unallocated and over-allocated amounts stay visible. The app does not invent income.
8. V1 safe-to-spend lists every term and does not subtract bills, loans, or savings goals. The screen states that those commitments wait for `planning`.
9. An enrolled user can tag a posted transaction, create a watchlist over tags or categories, and see matching posted rows and a period total. An overspend or watchlist breach shows an in-app alert.
10. Unauthenticated budget requests fail closed. A password-only or otherwise unverified session cannot read or write budget records. One user cannot read another user's envelopes, tags, or watchlists.
11. The signed-in user can mark a posted transaction excluded from budget. Account export includes budget periods, envelopes, allocations, tags, and watchlists. Password-confirmed deletion removes those records.
12. The signed-in shell can open the budget surface. Reports remain unavailable. Empty books show an honest empty budget state. No fake balances or sample envelopes appear.
13. Budget migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
14. Security model, privacy draft, feature checklist, README, and CHANGELOG describe budgeting, owner-scoped allocations, and remaining unavailable modules. A1, A2, and A4 can be marked present only after these criteria pass. A3 stays incomplete while `planning` commitments are absent.
15. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record envelope allocation, transfer, and period close without writing payees, notes, balances, or allocation amounts into routine logs.

## Out of Scope (Deferred)

- Recurring bills, cash-flow forecasts, savings goals, loans, long-term simulations — `planning`
- Full safe-to-spend that subtracts unpaid bills, loan payments, and savings goals — waits for `planning`
- Merchant normalisation and tag-based categorisation rules — `intelligence`
- Charts and downloadable reports — `reporting`
- Household shared budgets — `household`
- Email or push budget alerts
- Off-budget tracking accounts
- Production Cloudflare deploy
- Conflict-free offline budget edits across devices or household members

## Open Questions

None blocking. Approval accepted one budget currency per period with journal FX snapshots, unified envelopes and category limits, rollover default `none`, V1 safe-to-spend without planning commitments, and in-app tags, watchlists, and alerts.
