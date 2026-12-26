# Spec: reporting — V1

Extended on 2026-12-26 by [report downloads](SPEC-report-downloads.md), which adds PDF and XLSX downloads. All four Reports download controls now use the selected workspace and the last successfully applied filters. The original CSV and JSON file contents remain unchanged.

Status: approved  
Approved: 2026-12-25  
Module: `reporting`  
Depends on: `ledger`, `budgeting`, `planning`, `investments`, `business`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns filters, numeric report tables, charts, a daily-spend heatmap, period comparisons, and downloadable CSV or JSON reports. Ledger posting, budgets, planning commitments, investment lots, business invoices, merchant rules, households, and API keys stay in their own modules. A report reads posted and derived figures. It writes no journal and does not change a derived account balance.
2. Report queries belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Report reads must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts with no saved report definitions and no generated report files. The module does not insert sample transactions, sample charts, or sample report rows. Empty books stay empty until the user enters real records.
4. Money stays integer minor units. Ratios and allocation shares use integer basis points. Posted amounts keep their original currency. A converted reporting amount uses the FX snapshot stored on the journal. A missing snapshot fails closed for that amount: it is listed as unconverted and is not invented at 1:1 or today's rate. Historical reports use the stored snapshot. They do not silently revalue history with today's rate unless the report is explicitly a current-valuation report.
5. Income and expense reports omit transfers, credit-card payments, opening balances, and reversed rows. Refunds reduce expense. Split lines count in their own categories. Transactions marked `excludedFromReport` are omitted. Uncategorised posted spend is listed separately and is not invented into a named category.
6. V1 filters are an inclusive date range in the user's timezone, optional financial account, optional posting category, and optional tag. The default range is the current calendar month in that timezone, default `Asia/Colombo`. Merchant filters wait because this module does not depend on `intelligence`.
7. V1 report kinds are: income, expense, and net for the selected range; spend by category; a daily expense heatmap for the selected range; a comparison of the selected range with the immediately preceding range of equal length; budget allocated, spent, and remaining for a selected budget period; posted cash and bank balances beside the existing planning projection; investment allocation and numeric TWR or MWR from stored prices; and business P&L for a selected business and range. Each chart has a numeric table of the same figures. A missing input leaves that report unavailable rather than invented.
8. Charts and the heatmap are drawn from the integer series already returned by the report. Colour is not the only encoding. V1 does not add a charting library unless a later approved change verifies an AGPL-compatible package. Large calculations stay on the server or in indexed queries. The browser does not load a user's full history to draw a chart.
9. Downloadable V1 reports are CSV and JSON of the current filtered report. The later `report-downloads` module adds PDF and XLSX as described in `spec/SPEC-report-downloads.md`. Report downloads do not replace the existing posted-transaction CSV and JSON downloads from `import-export`. Generated report files are not kept after the download completes.
10. The signed-in shell can open Reports. Household and later modules stay unopened. Intelligence remains available. Generative answers stay unavailable.
11. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, create a paid chart service, or fetch live market data. Work stays on `develop`. `master` stays protected.
12. Pilot recurring cost stays USD 0 / LKR 0. Reporting endpoints require an enrolled TOTP session. Account export does not need a new reporting table in V1 because reports are derived. Password-confirmed deletion still removes the source records those reports read. Routine logs do not contain payees, raw descriptions, notes, balances, category names, or report totals.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy way to filter posted books and read the same figures as tables, charts, a daily-spend heatmap, and CSV or JSON downloads, without inventing balances or mixing projections into posted cash.

The user of this module is the product owner, running Monvra locally first. Success means they can open Reports, filter a posted LKR expense by the current month, see income, expense, net, category spend, the heatmap, and the prior-range comparison as labelled integer figures, download that filtered report as CSV and JSON, read budget, planning, investment, and business report kinds from the figures those modules already compute, and see an honest empty or unavailable state when the source data is missing. No sample charts appear. E4 can be marked present only after these criteria pass. PDF and XLSX are verified under `spec/SPEC-report-downloads.md`.

## Tech Stack

Accepted from research, ledger, ADR-003, and ADR-004. No new hosted analytics service.

- Domain: host-independent report filters, income and expense inclusion, period comparison, heatmap buckets, and fail-closed conversion rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger, budgeting, planning, investments, and business routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path. V1 reports are derived and add no sample rows
- UI: existing React, Vite, Tailwind, and design-system primitives, with accessible tables beside every chart
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library and no paid chart SaaS. The later `report-downloads` module adds the PDF and spreadsheet generators. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Report totals stay deterministic in-process or SQL aggregations.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, and intelligence commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → report filters, inclusion rules, comparisons, heatmap buckets, conversion fail-closed
packages/infra-db/migrations/        → reporting SQL only if a later approved change stores report definitions
apps/api/src/                        → reporting routes behind the enrolled-session gate
apps/web/src/                        → report filters, tables, charts, heatmap, and CSV or JSON download surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- report filters, income and expense totals, category rows, heatmap cells, comparison rows, and download payloads are derived, not stored as posted cash balances
- V1 stores no report snapshot table

A report total is not a posted balance. A projected cash figure is not a posted balance.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type ReportInclusionInput = {
  kind: 'income' | 'expense' | 'refund' | 'transfer' | 'card_payment' | 'opening_balance';
  reversed: boolean;
  excludedFromReport: boolean;
};

export function includeInIncomeExpenseReport(
  input: ReportInclusionInput,
): boolean {
  // transfers, card payments, opening balances, and reversed rows stay out
  // excludedFromReport rows stay out
}

export function compareReportRanges(input: {
  currentMinor: number;
  previousMinor: number;
}): { currentMinor: number; previousMinor: number; deltaMinor: number } {
  // integer minor units only
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Parse allocation shares as integer basis points. Do not persist `Number` floats.
- A report writes no journal and does not change a derived balance.
- Fail closed when a foreign-currency posted amount has no stored FX snapshot for a converted report total.
- Honour `excludedFromReport`.
- Never log payees, raw descriptions, notes, balances, category names, or report totals.
- Household stays unavailable after reporting ships.

## Testing Strategy

- Unit: transfers and card payments are omitted from income and expense; reversed and `excludedFromReport` rows are omitted; refunds reduce expense; a missing FX snapshot lists the amount as unconverted; heatmap buckets use the user's timezone date; period comparison uses integer minor units; domain reporting boundary
- API/integration: unauthenticated reporting requests return 401; signed-in without TOTP returns 403; a filtered income and expense report matches posted LKR books; another user cannot read these figures; a report read does not change balances; CSV and JSON downloads contain the filtered figures; budget, planning, investment, and business report kinds reuse those modules' figures
- Component: empty reports state, current-month filter, category table beside the chart, heatmap with numeric labels, comparison figures, download controls, household still unavailable
- E2E: enrolled user posts an LKR expense, opens Reports, sees the expense in the current-month total and category table, downloads CSV, and still sees household unavailable; keyboard can change the date range; axe or equivalent runs on the reports screen
- Accessibility: every chart has a table; heatmap cells expose values as text; WCAG 2.2 AA remains the target
- Docker: Compose path can read a filtered report against PostgreSQL
- Fixtures: synthetic books only. No sample charts in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep original currencies; convert only with the stored FX snapshot; omit transfers, card payments, reversed rows, and `excludedFromReport` rows from income and expense; keep projections distinct from posted balances; require an enrolled TOTP session; filter report queries by owner; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a charting, PDF, or spreadsheet library; storing saved report definitions; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`; fetching live CSE or other market data
- Never: write a journal from a report; invent an FX rate, quote, or missing total; treat a projection as posted cash; treat UI hiding as access control; implement households or API keys in this module; show fake financial data; mix sample charts into a real workspace; claim PDF or XLSX download before a licensed library is verified

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can open Reports and filter by date range, account, category, and tag. The default range is the current calendar month in the user's timezone.
3. Income, expense, and net for that filter omit transfers, credit-card payments, opening balances, reversed rows, and `excludedFromReport` rows. Refunds reduce expense. Split lines count in their categories. Uncategorised spend is listed separately.
4. Spend by category, the daily expense heatmap, and the prior-range comparison use the same filtered integer figures as the tables. Each chart has a numeric table. Colour is not the only encoding.
5. A converted total uses the journal FX snapshot. A missing snapshot lists that amount as unconverted. Historical reports do not revalue with today's rate.
6. Budget, planning, investment, and business report kinds read the figures those modules already compute. A missing source figure leaves that report unavailable. Posted cash stays distinct from projected cash. Investment market value stays distinct from posted cash. Business P&L stays distinct from posted cash.
7. The signed-in user can download the current filtered report as CSV and JSON. The later `report-downloads` module adds PDF and XLSX. A report read or download writes no journal and changes no derived balance.
8. Unauthenticated reporting requests fail closed. A password-only or otherwise unverified session cannot read reports. One user cannot read another user's report figures.
9. The signed-in shell can open the reports surface. Household remains unavailable. Empty books show an honest empty reports state. No fake balances or sample charts appear.
10. Reporting queries run on PostgreSQL. If a later approved change stores report definitions, D1 migration SQL exists even though cloud deploy stays unrun.
11. Security model, privacy draft, feature checklist, README, and CHANGELOG describe filters, charts, the heatmap, downloadable CSV and JSON reports, and remaining unavailable household. E4 can be marked present only after these criteria pass. PDF and XLSX are verified under `spec/SPEC-report-downloads.md`.
12. No mandatory paid service is added. New packages are AGPL-compatible. Routine logs do not contain payees, raw descriptions, notes, balances, category names, or report totals.

## Out of Scope (Deferred)

- PDF and XLSX report downloads — implemented by the later `report-downloads` module; see `spec/SPEC-report-downloads.md`
- Saved report definitions and scheduled report emails
- Merchant filters — `intelligence` is not a reporting dependency
- Live CSE prices, index series, and market charts
- Combined net-worth dashboards and general asset tracking — excluded D1
- Household shared reports — `household`
- Versioned public REST API keys — `developer-platform`
- Production Cloudflare deploy
- Conflict-free offline report caches across devices or household members

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: reports are derived and write no journal, filters stay date, account, category, and tag, charts have numeric tables, this module provides CSV and JSON downloads, PDF and XLSX are provided by `report-downloads`, missing FX snapshots fail closed, and household stays unavailable.
