# Spec: fx — V1

Status: approved  
Approved: 2026-12-23  
Module: `fx`  
Depends on: `identity`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns the currency catalogue, minor-unit exponents, dated rate history, manual rate entry, user-override rates, conversion of an amount, and conversion snapshots. Ledger accounts, journals, FX clearing, and exchange-difference posting belong to `ledger`. Multi-currency account balances, imports, budgets, and reports belong to later modules. Primary-currency preference remains an identity field; this module does not rewrite historical amounts when that preference changes.
2. V1 rate sources are `manual` and `user_override` only. ADR-006 stands: no CBSL scrape, no paid FX API, and no automatic reference-rate ingestion. A provider port exists so a later source can be added without rewriting conversion.
3. Rates belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control.
4. Money stays integer minor units. Rates are stored as a positive integer ratio, never as IEEE-754 floats. Conversion uses integer arithmetic and rounds half away from zero to the target currency’s minor unit. The original amount and currency are always preserved beside the converted result.
5. The catalogue stores ISO 4217 alphabetic codes and minor-unit exponents, including 0-decimal and 3-decimal currencies. Exponents come from a cited ISO 4217 or CLDR source recorded at implementation. The UI may highlight LKR, USD, EUR, GBP, and AUD; it must still accept other catalogue codes.
6. A missing rate fails closed. The app does not invent 1:1, does not substitute today’s rate for a missing historical date, and does not treat an indicative CBSL figure as the user’s bank rate.
7. Lookup uses the latest recorded rate on or before the requested effective date. If the direct pair is absent, the inverse of the opposite pair may be used. A same-currency conversion is identity and needs no stored rate.
8. Rate history is append-only. A correction adds a new row. Existing conversion snapshots stay immutable.
9. The product owner dogfoods on local Docker/PostgreSQL. This module does not deploy Cloudflare, buy a domain, or create a market-data account. Work stays on `develop`. `master` stays protected.
10. FX tables are added through explicit Monvra migrations for PostgreSQL and D1. Account deletion and export include this user’s FX records. Ledger deletion remains out of scope because the ledger does not exist yet.
11. Pilot recurring cost stays USD 0 / LKR 0. No sample rates or sample conversions are inserted into a real workspace.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy multi-currency foundation before any ledger posting exists: know each currency’s minor units, record the rates they actually use, convert an amount without losing the original, and keep a snapshot that later journals and reports can cite.

The user of this module is the product owner, running Monvra locally first. Success means they can maintain a personal rate book, convert amounts with stored source and effective date, export and delete those FX records with the account, and still see honest unavailable states for the ledger and later modules. No sample financial data appears. A5 remains CONDITIONAL because automatic reference-rate ingestion is still out of V1.

## Tech Stack

Accepted from research, identity, and ADR-006. No new hosted FX service.

- Domain: existing `packages/domain` money type, plus host-independent currency, rate, and conversion functions
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by `/api/workspace`
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No CBSL client, no paid market-data SDK, no floating-point money library.

Application dependencies must remain compatible with `AGPL-3.0-or-later`.

## Commands

Existing identity commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → currency catalogue types, rate ratio, conversion
packages/infra-db/migrations/        → FX SQL for Postgres and D1
apps/api/src/                        → FX routes behind the enrolled-session gate
apps/web/src/                        → rate-book and conversion surfaces in the signed-in shell
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `currency`: ISO code, minor-unit exponent, English name
- `fx_rate`: owner user id, base currency, quote currency, numerator, denominator, source, effective date, recorded-at UTC
- `fx_conversion_snapshot`: owner user id, original amount and currency, converted amount and currency, rate ratio, source, effective date, optional history-row id, created-at UTC

Identity `primaryCurrency` remains on the user record. After the catalogue exists, preference writes accept only catalogue codes.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type RateRatio = {
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  numerator: number;
  denominator: number;
};

export type ConversionSnapshot = {
  original: Money;
  converted: Money;
  rate: RateRatio;
  source: 'manual' | 'user_override';
  effectiveOn: string;
};

export function convertMoney(
  original: Money,
  rate: RateRatio,
  targetExponent: number,
): Money {
  // integer arithmetic only; original is not mutated
}
```

Rules:

- Parse rate input from a decimal string into a reduced positive integer ratio. Do not persist `Number` floats.
- Quote convention: `numerator / denominator` quote-major units per 1 base-major unit. Example: 1 USD = 305.25 LKR stores base `USD`, quote `LKR`, ratio `30525/100` or the reduced equivalent.
- Reject a zero, negative, or non-integer ratio.
- Fail closed when no usable rate exists for the requested pair and date.
- Never log full conversion payloads if they would put amounts into routine logs; follow the security model.
- Ledger, budgets, imports, and reports stay unavailable after FX ships.

## Testing Strategy

- Unit: ISO code validation, minor-unit exponents including JPY `0` and a 3-decimal currency, decimal-string to integer ratio, inverse ratio, half-away-from-zero rounding, identity conversion, missing-rate failure, domain package import boundary
- API/integration: unauthenticated FX requests return 401; signed-in without TOTP returns 403; rate create/list; conversion snapshot create; another user cannot read these rows; preference currency must be a catalogue code; export includes FX records; deletion removes them
- Component: empty rate book, rate entry, conversion form, missing-rate error, signed-in shell still shows no fake balances
- E2E: enrolled user records a USD/LKR rate, converts an amount, sees original and converted values plus source and date; keyboard can complete rate entry; ledger remains unavailable
- Accessibility: axe or equivalent on FX screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a rate and conversion against PostgreSQL

Do not claim a check passed unless it was run. Test rates are fixtures, not real household rates presented as market data.

## Boundaries

- Always: keep money in integer minor units; store rate source and effective date on every conversion; preserve original amount and currency; keep `packages/domain` host-independent; require an enrolled TOTP session for FX endpoints; filter FX rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a live rate provider; scraping or redistributing CBSL figures; creating hosted market-data accounts; deploying; adding a dependency whose licence is unclear; changing rounding mode after snapshots exist
- Never: use floating-point currency arithmetic; overwrite original amounts with converted amounts; invent a rate; scrape CBSL or bank sites; implement ledger posting, accounts, imports, budgets, or reports in this module; show fake financial data; mix sample rates into a real workspace; treat a preference currency change as a rewrite of stored snapshots

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. The currency catalogue exposes ISO codes and minor-unit exponents, including at least one 0-decimal and one 3-decimal currency, with the source of those exponents recorded.
3. An enrolled user can add a manual rate for a currency pair and effective date, list history, and add a later correction without rewriting earlier rows.
4. An enrolled user can convert an amount using a stored manual rate or a one-off user override. The result keeps the original amount and currency, the converted amount and currency, the integer rate ratio, the source, and the effective date.
5. Conversion uses integer arithmetic. A test fails if conversion stores or computes through a floating-point rate.
6. Missing rates fail closed. Same-currency conversion succeeds without a stored rate. Inverse lookup works when only the opposite pair exists.
7. Changing primary currency still stores a preference only. Existing snapshots keep their original currencies, rates, and dates.
8. Unauthenticated FX requests fail closed. A password-only or otherwise unverified session cannot read or write FX records.
9. One user cannot read another user’s rates or snapshots.
10. Identity preference updates reject a primary currency that is not in the catalogue.
11. Account export includes that user’s FX rates and conversion snapshots. Password-confirmed deletion removes those FX records.
12. The signed-in shell can open FX rate and conversion surfaces. Ledger, imports, budgets, and reports remain unavailable. No fake balances, transactions, or charts appear.
13. FX migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
14. Security model, privacy draft, feature checklist, README, and CHANGELOG describe manual FX, the missing automatic-rate feed, and the remaining unavailable modules.
15. No mandatory paid service is added. New packages are AGPL-compatible. A5 stays incomplete until a later authorised rate provider exists; the checklist must not mark automatic multi-currency feeds done.

## Out of Scope (Deferred)

- Ledger accounts, journals, FX clearing, and exchange-difference posting — `ledger`
- Multi-currency account balances, transfers, and reconciliation — `ledger`
- Statement import of foreign-currency lines — `import-export`
- Historical and current-valuation reports — `reporting`
- Investment prices and CSE data — `investments`
- Household-shared rate books — `household`
- Automatic CBSL or other provider ingestion — later, and only after reuse rights and a free commercial path are confirmed
- Paid market data, paid FX APIs, scraping
- Production Cloudflare deploy
- Treating A5 as fully complete while rates remain manual-only

## Open Questions

None blocking if the assumptions above are accepted. The items most likely to need a correction are per-user rather than global rates, inverse lookup, half-away-from-zero rounding, and tightening identity currency preference to the catalogue.
