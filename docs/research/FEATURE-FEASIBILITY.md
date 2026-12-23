# Feature Feasibility

Status: classified  
Module: `research`  
Spec: `spec/SPEC-research.md`  
Retrieved: 2026-12-22

## Research standard

Sources are preferred in this order:

1. Official product documentation
2. Official API documentation
3. Official pricing and terms of service
4. Government and regulatory publications
5. Official financial institution documentation
6. Official open-source repositories
7. Package documentation and release histories
8. Reliable technical publications
9. Developer communities and practical implementation discussions

Each important conclusion records source, retrieval date, whether the source is current, pricing and licensing, limitations, alternatives, and whether the conclusion is **verified** or **uncertain**.

Do not invent features, APIs, integrations, or capabilities. Do not mark a feature complete because a UI screen could exist.

Supporting research:

- `docs/research/SRI-LANKA-FINANCIAL-ECOSYSTEM.md`
- `docs/research/FREE-INFRASTRUCTURE.md`

## Status legend

| Status      | Meaning                                                               |
| ----------- | --------------------------------------------------------------------- |
| VERIFIED    | The feature can be implemented with documented capabilities.          |
| FEASIBLE    | The implementation is understood but requires engineering work.       |
| CONDITIONAL | Depends on an external provider, licence, service, or legal approval. |
| BLOCKED     | Cannot currently be implemented under the requirements.               |
| FUTURE      | Designed for expansion but not part of the initial implementation.    |

Each feature below has exactly one status.

## V1 exclusions

| Feature                              | Status | Note                                                                       |
| ------------------------------------ | ------ | -------------------------------------------------------------------------- |
| Automated bank aggregation           | FUTURE | Excluded from initial implementation. Keep a provider boundary. See B1.    |
| General asset and liability tracking | FUTURE | Excluded from initial implementation. Loan tracking remains in C4. See D1. |

## A. Budgeting and cash-flow methodologies

### A1. Zero-based / envelope budgeting

- Status: FEASIBLE
- Note: Envelope allocation is an application ledger of budgeted cash, separate from bank balances. Allocating to an envelope must not create a bank transaction. Monthly and custom periods, transfers, refunds, unallocated cash, and historical reconstruction are engineering work on top of the financial ledger.
- Source: product brief; no external provider required.

### A2. Category and rollover budgeting

- Status: FEASIBLE
- Note: Category groups, period limits, configurable rollover, negative rollover, and alerts are application rules. Users choose rollover behaviour. No external dependency.

### A3. Flex and safe-to-spend planning

- Status: FEASIBLE
- Note: Safe-to-spend is a deterministic calculation over income, bills, recurring items, loans, savings, and planned spending. Every figure must be explainable and must not double-count a commitment. Calculation belongs in the financial domain, not in UI components.

### A4. Watchlists and tags

- Status: FEASIBLE
- Note: Tags, watchlists, filters, tag budgets, and tag alerts are application features. Rules based on tags depend on B6.

### A5. Multi-currency support

- Status: CONDITIONAL
- Note: Multiple accounts, currencies, manual rates, user overrides, conversion, and historical valuation are feasible in the ledger. Automatic reference-rate ingestion is conditional.
- CBSL publishes indicative USD/LKR and derived indicative rates. Those are not a user's bank transaction rate. Source: https://www.cbsl.gov.lk/en/rates-and-indicators/exchange-rates, retrieved 2026-12-22.
- CBSL redistribution licence: uncertain. Site footer is All Rights Reserved; no open reuse licence was found.
- Fallback: manual rates plus a provider-independent interface. Every converted amount stores rate source and effective date.
- Evidence status: manual path FEASIBLE; automated CBSL ingestion CONDITIONAL.

## B. Account connectivity and data management

### B1. Automated bank aggregation

- Status: FUTURE
- Note: Excluded from V1. Research still required a future provider boundary.
- Plaid, Finicity, MX, SimpleFIN, and GoCardless were not verified as free commercial Sri Lankan retail coverage.
- CBSL 2020 Open Banking consultation is not a live third-party licence. A 2026 CBSL Satahana article still describes open banking as developmental.
- BOC Open Finance gateway, reported 2026-12-17, has no public developer portal or partner terms found. A bank-internal gateway is not third-party access.
- Never request or store online-banking passwords. Do not scrape internet-banking sessions.

### B2. File imports and exports

- Status: FEASIBLE
- Note: CSV, OFX, QFX, QIF, and CAMT.053 parsers, preview, mapping, duplicate detection, reversible batches, CSV/JSON export, and later OFX or CAMT interchange export are engineering work.
- OFX Banking Specification 2.3 is published by FDX: https://financialdataexchange.org/about-fdx/ofx-work-group/, retrieved 2026-12-22. QFX is treated as OFX-family; exact QFX extensions remain to be confirmed against sample files.
- CAMT.053 is an ISO 20022 message: https://www.iso20022.org/iso-20022-message-definitions, retrieved 2026-12-22.
- QIF has no single official ISO-style specification found in this pass. Parser work is still feasible from widely used record layouts, then tested with synthetic files.
- Sri Lankan banks do not share one CSV schema. Some document CSV/OFX/MT940, especially business channels. Several retail banks document PDF e-statements. Source: ecosystem research.
- XLS/XLSX: FEASIBLE as an additional parser if a maintained, appropriately licensed library is verified at implementation time.
- MT940: FEASIBLE where a bank documents it, including Commercial Bank business statements on request and People's Bank / Sampath corporate channels.
- PDF statements: CONDITIONAL on reliable extraction. Do not mark PDF import VERIFIED.
- Idempotent imports and minimum statement retention are required.

### B3. Migration tools

- Status: FEASIBLE
- Actual Budget export is a zip containing `db.sqlite` and `metadata.json`. Source: https://actualbudget.org/docs/api/reference/, retrieved 2026-12-22.
- Actual also imports CSV, QIF, OFX, QFX, and CAMT. Source: https://actualbudget.org/docs/transactions/importing/
- Target migration fields: accounts, transactions, categories, budgets, tags, opening balances, and rules where the source format permits.
- Firefly III export: official CSV export endpoints were not re-fetched in this pass. Status of Firefly mapping: uncertain until Firefly III API docs are read during `import-export` specification. Migration remains FEASIBLE if unsupported fields are preserved or reported, never silently discarded.

### B4. Double-entry bookkeeping

- Status: FEASIBLE
- Note: A genuine journal with debit and credit postings, integer minor units, atomic commits, and invariant tests is engineering work.
- D1 documents atomic multi-statement writes through `batch()` and rejects `BEGIN`/`COMMIT`. Source: https://developers.cloudflare.com/d1/worker-api/d1-database/, retrieved 2026-12-22. Docker/Postgres self-hosting can use ordinary transactions behind the same domain interface.
- Multicurrency posting, FX clearing, and exchange differences must be documented in the data model before implementation.

### B5. Transaction management

- Status: FEASIBLE
- Note: Manual entry, splits, transfers, card payments, refunds, recurring items, notes, tags, exclusions, reconciliation, reversible deletion, and audit history are application features on the ledger. Transfers must not count as income or expense. Undo uses compensating entries or reversible events.

### B6. Rules engine and intelligent categorisation

- Status: FEASIBLE
- Note: Local rules, merchant normalisation, user corrections, and confidence thresholds do not require a paid AI API. Low-confidence suggestions stay unapplied until the user accepts them.

## C. Forecasting, bills and financial goals

### C1. Recurring bills and subscription calendar

- Status: FEASIBLE
- Note: Recurrence rules, calendar, reminders, and user-approved detection from history are application features. Unused-subscription claims require user-provided usage evidence.

### C2. Short-term cash-flow projections

- Status: FEASIBLE
- Note: Up to 12-month projections from balances and known schedules. Actual and projected balances stay distinct. What-if changes must not mutate posted transactions.
- Constraint: Workers Free CPU is 10 ms per invocation. Heavy projection work should be incremental queries or browser-side calculation. Source: https://developers.cloudflare.com/workers/platform/limits/, retrieved 2026-12-22.

### C3. Long-term financial and retirement planning

- Status: FEASIBLE
- Note: Life scenarios and Monte Carlo with 10th/50th/90th percentiles and reproducible seeds are engineering work. Simulations are not guarantees.
- Constraint: run heavy simulations in the browser or another free environment that does not exceed serverless CPU limits.

### C4. Savings goals and loan tracking

- Status: FEASIBLE
- Note: Goals, contributions, amortisation, extra payments, snowball, and avalanche are deterministic calculations. This is not the excluded general asset and liability module.

## D. Net worth, investments and wealth tools

### D1. Asset and liability tracking

- Status: FUTURE
- Note: Excluded from V1, including property, vehicle valuation, crypto wallets, combined net-worth dashboards, and automated liability aggregation. Architecture must not block later addition. C4 loan tracking remains in V1.

### D2. Portfolio and investment analytics

- Status: CONDITIONAL
- Note: Manual holdings, lots, dividends, fees, realised/unrealised gains, TWR/MWR, allocation, historical values, and performance charts are FEASIBLE as engineering work.
- Live or redistributed CSE prices and index series are CONDITIONAL on a licence. CSE Annual Report 2024 states that market data is monetized through licensing. No free redistribution right was found. Source: https://cdn.cse.lk/pdf/annual-reports/Annual-Report-2024.pdf, retrieved 2026-12-22.
- Benchmark comparison is FEASIBLE with user-entered or CSV benchmark series. Automated CSE index ingestion stays CONDITIONAL on a licence.
- Market-news references are CONDITIONAL on a licensed or user-supplied source. No free commercial CSE news feed was verified in this pass. Do not scrape or fabricate news.
- Fallback: manual prices and CSV import. Never fabricate real-time prices.
- Analysis is informational, not regulated advice. Trade execution is out of V1.

### D3. Integrated financial services

- Status: FUTURE
- Note: High-yield savings, automated index investing, tax filing, estate planning, and advisor services require legal eligibility, provider availability, and commercial agreements. None was verified as a free, lawful, activatable V1 integration. Monvra does not itself provide those regulated services.

### D4. Side-hustle and business finance

- Status: CONDITIONAL
- Note: Business profiles, clients, invoices, mileage, P&L, and cash-flow reports are FEASIBLE engineering work.
- Tax estimates are CONDITIONAL on current IRD rates, tax year, effective date, and source. They must be labelled estimates. Automated filing stays FUTURE unless a free authorised service is verified.
- IRD published progressive individual rates and Rs. 1,800,000 personal relief for year of assessment 2025/2026, effective 1 April 2025. Sources: https://ird.gov.lk/en/publications/SitePages/tax_chart_2526.aspx and https://www.ird.gov.lk/en/Lists/Latest%20News%20%20Notices/Attachments/666/PN_IT_2025-01_26032025_E.pdf, retrieved 2026-12-22.
- Rates for year of assessment 2026/2027 were not verified in this pass. Do not hardcode 2025/2026 rates as current for a December 2026 pilot without checking the current IRD chart.

## E. Collaboration, AI and platform architecture

### E1. Household and partner collaboration

- Status: FEASIBLE
- Note: Households, invites with expiry, ownership transfer, shared and individual budgets, combined household spending, shared accounts and goals, roles, comments, and backend permission checks are engineering work. Invitation and recovery email to other people is CONDITIONAL on outbound email; see operational blockers.

### E2. Conversational AI advisor

- Status: CONDITIONAL
- Note: A rule-based assistant over local financial queries is FEASIBLE and is the zero-cost default. Generative answers are CONDITIONAL on a free suitable model or a user-supplied provider key, plus explicit consent before any external processing of financial records.
- No free generative provider with acceptable commercial and data-processing terms was verified in this pass.
- Never present deterministic calculations as generative AI. The assistant must not post ledger changes without explicit user authorisation.

### E3. Financial health score

- Status: FEASIBLE
- Note: Transparent factor scoring from savings rate, emergency fund, debt-to-income, budget adherence, and cash-flow stability. No unsupported population comparisons.

### E4. Reporting and visual analytics

- Status: FEASIBLE
- Note: Filters, charts, heatmaps, and comparisons are engineering work. Large calculations should use indexed queries or client-side aggregation, not full-history browser loads.
- PDF/XLSX download depends on a maintained, appropriately licensed library, verified at implementation time.

### E5. Self-hosting, security and APIs

- Status: FEASIBLE
- Note: Docker, environment config, local database, migrations, PWA, REST API, API keys, HMAC webhooks, and versioned docs are engineering work.
- Offline sync for a multi-user database requires explicit conflict handling. Do not claim conflict-free multi-device collaboration.
- Auth: Better Auth documents Cloudflare Workers setup. Source: https://better-auth.com/docs/guides/cloudflare, retrieved 2026-12-22. Passkeys, TOTP, and recovery still need implementation-time verification.
- Bot protection: Cloudflare Turnstile Free is documented. Source: https://developers.cloudflare.com/turnstile/plans/

## Additional platform requirements

| Requirement                                 | Status      | Note                                                                                                  |
| ------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------- |
| Zero-cost pilot hosting on a free subdomain | FEASIBLE    | Cloudflare Free quotas verified. Not production-grade reliability and not unlimited scale.            |
| Custom domain                               | CONDITIONAL | Optional for hosting. Required for Resend mail to other users. Ask first before purchase.             |
| Password recovery email to any user         | CONDITIONAL | Resend `resend.dev` can mail only the account owner. Verified domain required otherwise.              |
| Independent backups                         | FEASIBLE    | D1 Time Travel is 7 days on Free and is not an independent backup. Export is required.                |
| Vercel Hobby hosting                        | BLOCKED     | Hobby is personal or non-commercial only. Source: https://vercel.com/legal/terms                      |
| PDPA processing duties from 1 January 2027  | CONDITIONAL | Parts I and III commence then. Legal review still required. Parts II, IV, VII commencement uncertain. |
| English UI with i18n prepared               | FEASIBLE    | No translation vendor required for V1.                                                                |
| Sample data only in a demo environment      | FEASIBLE    | Product rule.                                                                                         |

## Legal and operational blockers

1. Outbound email to other users needs a verified sending domain. Until then, recovery, verification, and household invites are limited.
2. CBSL rate redistribution rights are uncertain. Manual FX is the safe V1 default.
3. CSE prices cannot be redistributed without a licence. Manual or CSV prices only.
4. PDF bank statements are common and extraction reliability is unproven.
5. No verified free third-party Sri Lankan bank aggregation API.
6. D1 Free: 500 MB per database, 7-day recovery, 10 ms Worker CPU. Independent backups and browser-side heavy compute are required.
7. IRD 2026/2027 rates were not verified. Tax estimates must be year-scoped and labelled estimates.
8. PDPA legal review is required before inviting the circle. This research is not legal advice.
9. Free-tier terms can change. Zero-cost operation is quota-bound, not a permanence or SLA claim.
10. Neon and Supabase commercial-use terms were not re-verified in this pass.

## Classification index

| Id  | Status      |
| --- | ----------- |
| A1  | FEASIBLE    |
| A2  | FEASIBLE    |
| A3  | FEASIBLE    |
| A4  | FEASIBLE    |
| A5  | CONDITIONAL |
| B1  | FUTURE      |
| B2  | FEASIBLE    |
| B3  | FEASIBLE    |
| B4  | FEASIBLE    |
| B5  | FEASIBLE    |
| B6  | FEASIBLE    |
| C1  | FEASIBLE    |
| C2  | FEASIBLE    |
| C3  | FEASIBLE    |
| C4  | FEASIBLE    |
| D1  | FUTURE      |
| D2  | CONDITIONAL |
| D3  | FUTURE      |
| D4  | CONDITIONAL |
| E1  | FEASIBLE    |
| E2  | CONDITIONAL |
| E3  | FEASIBLE    |
| E4  | FEASIBLE    |
| E5  | FEASIBLE    |
