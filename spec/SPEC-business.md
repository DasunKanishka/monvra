# Spec: business — V1

Status: approved  
Approved: 2026-12-24  
Module: `business`  
Depends on: `ledger`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns business profiles, clients, invoices, mileage records, numeric P&L, numeric business cash figures, and labelled tax estimates. Ledger cash, bank, and card posting stay in `ledger`. FX rates stay in `fx`. Charts, downloadable reports, merchant rules, households, and API keys stay in their own modules. Creating a business, client, draft invoice, sent invoice, void invoice, or mileage record writes no journal. Recording an invoice payment or a mileage reimbursement requires a posted ledger transaction on a linked business account.
2. Business records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Tables keep a user owner now and must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts with no businesses, clients, invoices, mileage records, or tax-rate tables. The module does not insert sample clients, sample invoices, or sample mileage. Empty books stay empty until the user enters real records.
4. Money stays integer minor units. Business figures use one business currency, defaulting to the user's primary-currency preference. Posted amounts keep their original currency. Conversion into the business currency uses the FX snapshot stored on the journal. A missing snapshot fails closed for that amount: it is listed as unconverted and is not invented at 1:1 or today's rate.
5. A user may own more than one business. Each business has a name, optional notes, a default currency, and one or more linked settlement accounts whose kind is `bank` or `cash`. A linked account belongs to that user and may be linked to only one business. Personal accounts stay unlinked. Linking an account writes no journal and does not change its derived balance.
6. Business P&L and business cash figures read posted income and expense on that business's linked accounts only. Transfers between the user's own accounts stay transfers. Personal unlinked accounts are omitted from business P&L. Because linked accounts remain ordinary cash or bank accounts, their posted balances still count in personal planning cash-flow and safe-to-spend: that cash is real money. Business P&L stays a separate derived view and is not added into posted balances.
7. An invoice belongs to one business and one client. It stores issue date, optional due date, currency, integer line amounts, and a total equal to the sum of those lines. Status is `draft`, `sent`, `paid`, or `void`. Draft, sent, and void invoices write no journal. An invoice becomes paid only when the user links a posted, non-reversed income transaction on a linked business account whose amount and currency match the invoice total. A reversed linked row returns the invoice to `sent`. V1 is cash-basis: unpaid invoices are receivables in the invoice list only. They are not posted as accounts-receivable balances.
8. A client stores a name and optional contact note. Client records are not payees and do not create ledger categories. Deleting a client is refused while invoices exist; archive is allowed.
9. A mileage record stores trip date, integer metres, purpose, optional client id, and an optional user-entered rate as integer minor units per kilometre. Distance is stored as integer metres. A kilometre figure is derived for display and for the rate calculation. The estimated mileage amount is derived and writes no journal. A reimbursement becomes posted only when the user links a posted income transaction on a linked business account. Unreimbursed mileage does not change any account balance.
10. Tax figures are labelled estimates, not advice and not a filing. A tax-rate table stores jurisdiction, year of assessment, effective date, source citation, personal relief minor units, and progressive bands as integer minor units and integer basis-point rates. The estimate uses that business's posted P&L profit for the year of assessment after stored relief. If no sourced table exists for the requested year, the tax figure is unavailable. The app does not hardcode 2025/2026 IRD rates as current for a December 2026 pilot. Automated filing stays out.
11. The signed-in shell can open Business. Reports stay unavailable. Intelligence, household, and later modules stay unopened.
12. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, create a paid tax service, or email invoices. Work stays on `develop`. `master` stays protected.
13. Pilot recurring cost stays USD 0 / LKR 0. Business endpoints require an enrolled TOTP session. Account export includes this user's businesses, linked account ids, clients, invoices, invoice lines, mileage records, and tax-rate tables. Password-confirmed deletion removes them. Routine logs do not contain business names, client names, invoice notes, mileage purposes, balances, or notes.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy side-hustle books view before reports or tax filing exist: keep each business on its own cash or bank accounts, record clients and invoices without inventing income, log mileage without changing balances, read numeric P&L from posted activity, and show a tax estimate only when a sourced rate table exists.

The user of this module is the product owner, running Monvra locally first. Success means they can open a business linked to a real LKR cash or bank account, create a client and invoice, confirm the settlement balance stays unchanged until a matching posted income row is linked, see P&L stay distinct from posted cash, export and delete those business records with the account, and still see an honest unavailable state for reports. No sample clients or invoices appear. D4 can be marked present only after these criteria pass, and remains CONDITIONAL because tax estimates depend on sourced rates.

## Tech Stack

Accepted from research, ledger, ADR-003, and ADR-004. No new hosted invoicing or tax service.

- Domain: host-independent invoice totals, cash-basis payment matching, mileage amount, business P&L, and tax-estimate rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger, planning, and investments routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library, no invoice PDF generator, no tax-filing SDK. Application dependencies must remain compatible with `AGPL-3.0-or-later`. P&L and tax stay deterministic in-process calculations.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, and investments commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → invoice totals, payment matching, mileage, P&L, and tax-estimate rules
packages/infra-db/migrations/        → business SQL for Postgres and D1
apps/api/src/                        → business routes behind the enrolled-session gate
apps/web/src/                        → business, client, invoice, mileage, P&L, and tax-estimate surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `business_profile`: owner user id, name, optional notes, default currency, archived flag
- `business_account_link`: owner user id, business id, financial account id
- `business_client`: owner user id, business id, name, optional contact note, archived flag
- `business_invoice`: owner user id, business id, client id, issue date, optional due date, currency, total minor units, status (`draft` \| `sent` \| `paid` \| `void`), optional linked transaction id
- `business_invoice_line`: owner user id, invoice id, description, amount minor units
- `mileage_record`: owner user id, business id, trip date, distance metres, purpose, optional client id, optional rate minor units per kilometre, optional linked reimbursement transaction id
- `tax_rate_table`: owner user id, jurisdiction, year of assessment, effective date, source citation, personal relief minor units, currency
- `tax_rate_band`: owner user id, tax-rate table id, threshold minor units, rate basis points
- business P&L, cash figures, mileage estimates, and tax estimates are derived, not stored as posted cash balances

An invoice is not a posted transaction. A mileage record is not a bank movement.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type InvoiceLine = {
  amountMinor: number;
};

export function invoiceTotalMinor(lines: InvoiceLine[]): number {
  // sum integer line amounts
  // refuse an empty invoice or a non-integer amount
}

export function invoicePaymentMatches(input: {
  invoiceTotalMinor: number;
  invoiceCurrency: string;
  postedAmountMinor: number;
  postedCurrency: string;
  postedKind: 'income' | 'expense' | 'transfer';
  reversed: boolean;
}): boolean {
  // paid only when a posted income row matches amount and currency
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Parse distance from a decimal kilometre string into integer metres. Do not persist `Number` floats.
- Creating a business, client, invoice, or mileage record writes no journal.
- An invoice payment or mileage reimbursement changes a balance only because of the linked posted transaction.
- Fail closed when a foreign-currency posted amount has no stored FX snapshot for conversion into the business currency.
- Do not mix business P&L or unpaid invoice totals into posted cash, safe-to-spend, or cash-flow.
- Never log business names, client names, invoice notes, mileage purposes, balances, or notes.
- Reports stay unavailable after business ships.

## Testing Strategy

- Unit: invoice total sums integer lines and refuses an empty invoice; payment matches only a posted income row with the same amount and currency; a reversed row does not keep an invoice paid; mileage stores integer metres; mileage estimate uses integer rate arithmetic; P&L includes posted income and expense on linked accounts and omits unlinked personal accounts; transfers are not income or expense; tax estimate is unavailable without a sourced table; domain business boundary
- API/integration: unauthenticated business requests return 401; signed-in without TOTP returns 403; create business, client, invoice, and mileage; another user cannot read these rows; creating or sending an invoice does not change balances; linking a matching posted income row marks the invoice paid; export includes business records; deletion removes them
- Component: empty business state, business create with a linked LKR cash or bank account, client and invoice create, unpaid invoice with unchanged account balance, mileage log, numeric P&L, tax unavailable without a sourced table, reports still unavailable
- E2E: enrolled user posts or uses an LKR cash or bank account, creates a business linked to that account, creates a client and invoice, confirms the account balance is unchanged, posts matching income, links it, and sees the invoice paid because of that posting; keyboard can create an invoice; reports remain unavailable
- Accessibility: axe or equivalent on business screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a business, a client, and an invoice against PostgreSQL
- Fixtures: synthetic books only. No sample clients or invoices in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units and distance in integer metres; keep invoices and mileage separate from posted balances until a posted row is linked; derive P&L from posted activity on linked accounts; require an enrolled TOTP session; filter business rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: posting an invoice as accounts receivable; adding a business financial-account kind; storing sample clients; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`; fetching any external tax-rate feed; emailing invoices
- Never: invent income because an invoice was sent; use floating-point currency or distance arithmetic; invent an FX rate or a tax rate; treat unpaid invoices as posted cash; treat UI hiding as access control; implement charts, reports, automated filing, households, or API keys in this module; show fake financial data; mix sample clients into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create a business, link one or more existing LKR cash or bank accounts, and create a client. Linking an account writes no journal.
3. An enrolled user can create a draft invoice with integer line amounts and a total equal to the sum of those lines. Creating, sending, or voiding the invoice writes no journal and does not change any derived account balance.
4. An invoice becomes paid only when the user links a posted, non-reversed income transaction on a linked business account whose amount and currency match the invoice total. A reversed linked row returns the invoice to sent.
5. An enrolled user can record mileage in integer metres with an optional integer rate. The mileage estimate writes no journal. Linking a posted reimbursement income row does not change the balance by itself.
6. Numeric P&L for a date range sums posted income and expense on that business's linked accounts, omits unlinked personal accounts, and treats transfers as transfers. Business P&L stays distinct from posted cash.
7. Unpaid invoice totals stay in the invoice list. Safe-to-spend and 12-month cash-flow do not treat unpaid invoices as posted cash. Linked business account balances still count as real cash in those personal figures.
8. A foreign-currency posted amount converts into the business currency only with the stored FX snapshot. A missing snapshot leaves that amount unconverted and visible.
9. A tax estimate is labelled as an estimate and is available only when a sourced tax-rate table exists for the requested year of assessment. Otherwise the tax figure is unavailable. The app does not file a return.
10. Unauthenticated business requests fail closed. A password-only or otherwise unverified session cannot read or write business records. One user cannot read another user's businesses, clients, invoices, or mileage.
11. Account export includes businesses, account links, clients, invoices, invoice lines, mileage records, and tax-rate tables. Password-confirmed deletion removes those records.
12. The signed-in shell can open the business surface. Reports remain unavailable. Empty books show an honest empty business state. No fake balances, sample clients, or sample invoices appear.
13. Business migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
14. Security model, privacy draft, feature checklist, README, and CHANGELOG describe business, dedicated linked accounts, cash-basis invoices, and remaining unavailable modules. D4 can be marked present only after these criteria pass, and tax estimates stay CONDITIONAL on sourced rates.
15. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record business, client, invoice, mileage, and tax-table changes without writing business names, client names, invoice notes, mileage purposes, balances, or notes into routine logs.

## Out of Scope (Deferred)

- Accrual accounting and accounts-receivable journals
- Invoice PDF generation and email delivery
- Recurring invoices and automatic payment detection
- Inventory, payroll, and supplier bills beyond ordinary ledger expenses
- Multi-currency invoice lines on one invoice
- Charts, heatmaps, and downloadable P&L reports — `reporting`
- Merchant normalisation and categorisation rules — `intelligence`
- Household shared businesses — `household`
- Business investment books beyond posting ordinary trades in `investments`
- Automated IRD filing or a live tax-rate feed
- Hardcoded 2025/2026 IRD rates treated as current without a stored source
- Production Cloudflare deploy
- Conflict-free offline business edits across devices or household members

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: dedicated linked cash or bank accounts, cash-basis invoices, payment by linking a matching posted income row, mileage as a log until reimbursed, numeric P&L without charts, tax estimates only from sourced tables, and reports still unavailable.
