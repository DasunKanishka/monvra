# Spec: investments — V1

Status: approved  
Approved: 2026-12-24  
Module: `investments`  
Depends on: `ledger`, `fx`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns manual portfolios, user-defined securities, manual and CSV prices, buy, sell, dividend, fee, and split records, holding lots, cost basis, realised and unrealised gains, allocation, numeric time-weighted and money-weighted return, and numeric benchmark series. Ledger cash, bank, and card posting stay in `ledger`. FX rates stay in `fx`. Charts, downloadable reports, live CSE prices, trade execution, property and vehicle valuation, crypto wallets, combined net-worth dashboards, business invoices, households, and API keys stay in their own modules or out of V1. Recording a price writes no journal. A buy, sell, cash dividend, or cash fee writes a balanced journal through the existing ledger posting path so derived cash balances stay honest.
2. Investment records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Tables keep a user owner now and must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts with no portfolios, securities, prices, lots, or holdings. The module does not insert sample tickers, sample prices, or sample trades. Empty books stay empty until the user enters real holdings.
4. Money stays integer minor units. Quantity stays a positive integer of millionths of a unit (`1_000_000` scale units = 1 whole unit). Unit prices are stored as a positive integer ratio of quote-currency minor units per millionth-quantity unit, never as IEEE-754 floats. Original quantity, original cost, quote currency, price source, and effective date are preserved. Analysis figures use one investments currency, defaulting to the user's primary-currency preference. Conversion uses the FX snapshot stored on the journal for posted cash amounts, and the latest manual or user-override FX rate on or before the valuation date for a current holding value. A missing rate or missing price fails closed for that figure: it is listed as unvalued or unconverted and is not invented at 1:1, today's price, or a live CSE quote.
5. V1 securities are user-defined instruments with a name, optional ticker, quote currency, and quantity scale. CSE, unit trusts, and foreign shares are allowed as user-entered names. The app does not fetch live or redistributed CSE prices, index series, or market news. ADR-006 stands.
6. A portfolio has a name, a quote currency, and one linked settlement account whose kind is `bank` or `cash`. Buys, sells, cash dividends, and cash fees post against that settlement account and a portfolio investment-asset ledger account created with the portfolio. Cash left in the settlement account remains that account's derived balance. Market value of holdings is a derived valuation and is not added into posted cash, safe-to-spend, or the 12-month cash-flow projection. Planning cash-flow still starts from cash and bank balances only.
7. V1 lot costing is FIFO. A sell consumes the oldest remaining lots first. Cost basis of consumed lots leaves the investment-asset account. Any difference between net sale proceeds and that cost basis posts to realised investment gain or loss. Specific-lot identification and average-cost costing stay deferred. A sell that exceeds remaining quantity fails closed and posts nothing.
8. A cash dividend posts dividend income to the settlement account and does not change lot quantity. A reinvested dividend is recorded as a buy at the user-entered price and quantity, and posts the same way as a buy. A cash fee posts fee expense from the settlement account. A manual split multiplies remaining lot quantity and keeps total cost basis; it writes no journal. Bonus issues, rights issues, and mergers that need cash or new instruments stay deferred.
9. Prices are append-only. A correction adds a new row. Lookup uses the latest recorded price on or before the requested date for that security. CSV price import is preview-then-commit, accepts rows for securities the user already defined, and reports unknown tickers rather than inventing securities. Duplicate prices for the same security, date, and source are skipped. Price CSV is not a bank statement and does not post journals.
10. Realised gain uses consumed FIFO cost basis. Unrealised gain uses remaining cost basis and the latest price on or before the valuation date. Allocation is each valued holding's market value divided by the portfolio's valued total. A holding with no price on or before the date is listed as unvalued and is omitted from the valued total rather than valued at cost. Historical holding value uses the price and FX rate on or before each requested date. Charts stay in `reporting`.
11. Time-weighted return uses portfolio valuations at each external cash-flow date in the requested range. Money-weighted return is the internal rate of those dated cash flows. If a required valuation has no price, or the money-weighted calculation does not converge, the figure is unavailable rather than invented. A user-entered benchmark series may be compared as numeric start and end values. Automated CSE index ingestion stays out.
12. The signed-in shell can open Investments. Reports stay unavailable. Business stays unopened. Performance and analysis are informational, not regulated advice. Trade execution is out of V1.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, create a market-data account, or scrape CSE. Work stays on `develop`. `master` stays protected.
14. Pilot recurring cost stays USD 0 / LKR 0. Investment endpoints require an enrolled TOTP session. Account export includes this user's portfolios, securities, prices, investment transactions, lots, and benchmark series. Password-confirmed deletion removes them. Routine logs do not contain security names, tickers, quantities, prices, balances, or notes.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy manual portfolio before reports or live market data exist: record the instruments they actually hold, post buys, sells, dividends, and fees through the ledger, keep FIFO lots and cost basis, value holdings only from stored prices, and keep market value distinct from posted cash.

The user of this module is the product owner, running Monvra locally first. Success means they can open a portfolio against a real LKR cash or bank account, record a synthetic or real holding, enter a price, see quantity, cost basis, market value, and gains without fake quotes, export and delete those investment records with the account, and still see an honest unavailable state for reports. No sample portfolios appear. D2 can be marked present only after these criteria pass, and remains CONDITIONAL because live CSE prices stay out.

## Tech Stack

Accepted from research, ledger, FX, ADR-003, ADR-004, and ADR-006. No new hosted market-data service.

- Domain: host-independent quantity scale, FIFO lots, cost basis, price lookup, holding valuation, allocation, TWR, and MWR rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger and planning routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library, no CSE client, no paid quote SDK, no charting library in this module. Application dependencies must remain compatible with `AGPL-3.0-or-later`. TWR and MWR stay deterministic in-process calculations.

## Commands

Existing identity, FX, ledger, import-export, budgeting, and planning commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → quantity, FIFO lots, valuation, allocation, TWR, and MWR rules
packages/infra-db/migrations/        → investments SQL for Postgres and D1
apps/api/src/                        → investment routes behind the enrolled-session gate
apps/web/src/                        → portfolio, trade, price, and holdings surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `investment_portfolio`: owner user id, name, quote currency, settlement account id, investment-asset ledger account id, archived flag
- `security`: owner user id, name, optional ticker, quote currency, quantity scale
- `security_price`: owner user id, security id, effective date, price numerator, price denominator, source (`manual` \| `csv_import`)
- `investment_transaction`: owner user id, portfolio id, security id, kind (`buy` \| `sell` \| `dividend` \| `fee` \| `split`), trade date, quantity scale units, cash amount minor units, currency, optional linked journal id
- `holding_lot`: owner user id, portfolio id, security id, opened by buy transaction id, original quantity scale units, remaining quantity scale units, remaining cost minor units, currency
- `benchmark_series`: owner user id, name, dated integer values entered by the user
- market value, gains, allocation, TWR, and MWR are derived, not stored as posted cash balances

A price is not a posted transaction. A holding lot is not a cash balance.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type FifoLot = {
  remainingQuantityScale: number;
  remainingCostMinor: number;
};

export function consumeFifoLots(
  lots: FifoLot[],
  sellQuantityScale: number,
): { consumedCostMinor: number; lots: FifoLot[] } {
  // consume oldest remaining lots first
  // refuse a sell that exceeds remaining quantity
  // leftover cost stays on the residual lot in integer minor units
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Parse quantity from a decimal string into millionths. Do not persist `Number` floats.
- Recording a price writes no journal.
- A buy, sell, cash dividend, or cash fee posts a balanced journal. A failed post leaves lots and balances unchanged.
- Fail closed when a valuation has no stored price on or before the date, or when a foreign amount has no stored FX rate or journal snapshot.
- Do not mix holding market value into posted cash, safe-to-spend, or cash-flow.
- Never log security names, tickers, quantities, prices, balances, or notes.
- Reports stay unavailable after investments ships.

## Testing Strategy

- Unit: quantity parsing at millionths; FIFO consumes oldest lots and refuses an oversell; remaining cost stays in integer minor units; price lookup uses the latest row on or before the date; missing price fails closed; market value and unrealised gain use remaining quantity and stored price; cash dividend does not change quantity; split preserves total cost basis; TWR and MWR return unavailable when a required valuation is missing; domain investments boundary
- API/integration: unauthenticated investment requests return 401; signed-in without TOTP returns 403; create portfolio, security, price, buy, and sell; another user cannot read these rows; a buy reduces the settlement account's derived balance; recording a price does not change balances; export includes investment records; deletion removes them
- Component: empty investments state, portfolio create, buy, holdings with quantity and cost basis, price entry, unvalued holding when no price exists, reports still unavailable
- E2E: enrolled user posts or uses an LKR cash or bank account, creates a portfolio and security, records a buy, confirms the settlement balance changed because of the posting, enters a price, and sees market value distinct from posted cash; keyboard can record a buy; reports remain unavailable
- Accessibility: axe or equivalent on investments screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a portfolio, a buy, and a price against PostgreSQL
- Fixtures: synthetic books only. No sample portfolios in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units and quantity in integer scale units; post cash-moving investment events through the ledger; derive holdings from lots; require an enrolled TOTP session; filter investment rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding an investment financial-account kind; changing lot method after trades exist; storing sample portfolios; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`; fetching any external price
- Never: scrape or fabricate CSE prices; use floating-point currency or quantity arithmetic; invent a price or FX rate; treat market value as posted cash; oversell a holding; treat UI hiding as access control; implement charts, reports, trade execution, business invoices, households, or API keys in this module; show fake financial data; mix sample portfolios into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create a portfolio linked to an existing LKR cash or bank account, create a user-defined security, and record a buy with integer cash amount and quantity.
3. A buy, sell, cash dividend, or cash fee writes a balanced journal and changes the settlement account's derived balance. Recording a price writes no journal and does not change that balance.
4. Holdings and FIFO lots are derived from investment transactions. A sell consumes oldest lots first, posts realised gain or loss from consumed cost basis, and fails closed if quantity is insufficient.
5. A cash dividend posts income and leaves lot quantity unchanged. A manual split changes quantity and preserves total cost basis without writing a journal.
6. An enrolled user can enter a manual price and import a CSV of prices for existing securities. Lookup uses the latest price on or before the requested date. An unknown CSV ticker is reported and does not create a security.
7. Market value, unrealised gain, and allocation use stored prices only. A holding with no price on or before the valuation date is listed as unvalued. The app does not invent a quote.
8. Holding market value stays distinct from posted cash. Safe-to-spend and 12-month cash-flow do not treat holding market value as spendable cash.
9. A foreign-currency posted cash amount converts only with the journal FX snapshot. A current foreign holding value converts only with a stored FX rate on or before the valuation date. A missing rate leaves that amount unconverted and visible.
10. Numeric TWR and MWR are available when every required valuation has a stored price. Otherwise those figures are unavailable. A user-entered benchmark series can be read as numbers. No chart is required.
11. Unauthenticated investment requests fail closed. A password-only or otherwise unverified session cannot read or write investment records. One user cannot read another user's portfolios, securities, prices, or lots.
12. Account export includes portfolios, securities, prices, investment transactions, lots, and benchmark series. Password-confirmed deletion removes those records.
13. The signed-in shell can open the investments surface. Reports remain unavailable. Empty books show an honest empty investments state. No fake balances, sample tickers, or sample prices appear.
14. Investment migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
15. Security model, privacy draft, feature checklist, README, and CHANGELOG describe investments, owner-scoped holdings, manual prices, and remaining unavailable modules. D2 can be marked present only after these criteria pass, and live CSE prices stay out.
16. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record portfolio, security, price, trade, dividend, fee, and split changes without writing security names, tickers, quantities, prices, balances, or notes into routine logs.

## Out of Scope (Deferred)

- Live or redistributed CSE prices, index series, and market news
- Scraping broker portals or CSE pages
- Charts, heatmaps, and downloadable performance reports — `reporting`
- Specific-lot identification and average-cost costing
- Bonus issues, rights issues, and mergers that need cash or new instruments
- Trade execution and brokerage order placement
- Automatic dividend detection from posted history
- Property, vehicle, crypto, and combined net-worth tracking — excluded D1
- Tax lots and capital-gains tax estimates
- Business investment books — `business`
- Household shared portfolios — `household`
- Production Cloudflare deploy
- Conflict-free offline investment edits across devices or household members

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: manual and CSV prices only, FIFO lots, millionths quantity scale, settlement against an existing cash or bank account, cash-moving trades post journals, market value stays out of posted cash and safe-to-spend, numeric TWR/MWR without charts, and live CSE data deferred.
