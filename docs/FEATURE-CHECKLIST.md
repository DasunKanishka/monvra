# Feature checklist

Status tracks the product brief against implementation. A listed feature is not complete because a screen could exist.

Legend:

- `foundation` — present in the foundation module
- `identity` — present in the identity module
- `fx` — present in the FX module
- `ledger` — present in the ledger module
- `import-export` — present in the import-export module
- `budgeting` — present in the budgeting module
- `planning` — present in the planning module
- `investments` — present in the investments module
- `business` — present in the business module
- `intelligence` — present in the intelligence module
- `reporting` — present in the reporting module
- `household` — present in the household module
- `developer-platform` — present in the developer-platform module
- `spreadsheet-import` — present in the spreadsheet-import module
- `third-party-migration` — present in the third-party-migration module
- `recurrence-detect` — present in the recurrence-detect module
- `loan-payoff` — present in the loan-payoff module
- `long-term-planning` — present in the long-term-planning module
- `report-downloads` — present in the report-downloads module
- `not started` — belongs to a later module
- `excluded` — out of V1

Research status comes from `docs/research/FEATURE-FEASIBILITY.md`.

## Foundation

| Item | Status |
| --- | --- |
| pnpm workspace, lint, typecheck, test, build | foundation |
| Host-independent domain package and integer money | foundation |
| Health API, env validation, redacted logs | foundation |
| Docker Compose with PostgreSQL | foundation |
| D1 and file-adapter plumbing | foundation |
| Wrangler config for a free hostname, not deployed | foundation |
| Design tokens, light and dark themes | foundation |
| App shell with signed-in financial modules | foundation, identity, fx, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform, spreadsheet-import, third-party-migration, recurrence-detect, loan-payoff, long-term-planning |
| PWA manifest and service worker for the shell | foundation |
| Security headers and CSP | foundation |
| AGPLv3 licence, Corresponding Source offer showing the running commit, and third-party notices | foundation |
| Registration, login, sessions, 2FA, recovery, profile | identity |
| Locale and currency preference UI | identity |
| Passkeys that still require TOTP | identity |
| Identity export and password-confirmed deletion | identity |
| Auth rate limits and optional Turnstile | identity |
| ISO currency catalogue and minor-unit exponents | fx |
| Manual per-user FX rates and conversion snapshots | fx |
| Catalogue-backed primary-currency preference | fx |
| FX records in account export and deletion | fx |
| Owner-scoped accounts, journals, and derived balances | ledger |
| Transaction posting, reversal, and reconciliation | ledger |
| Ledger records in account export and deletion | ledger |
| Local unposted transaction drafts | ledger |
| CSV mapping, OFX, QFX, QIF, CAMT.053, and MT940 import | import-export |
| Preview, commit, duplicate skip, and reversible import batches | import-export |
| CSV and JSON downloads of posted transactions | import-export |
| Monvra JSON restore into an empty owner workspace | import-export |
| Import records in account export and deletion | import-export |
| Budget periods, envelopes, allocations, rollover, tags, and watchlists | budgeting |
| Bounded safe-to-spend without planning commitments | budgeting |
| Budget records in account export and deletion | budgeting |
| Recurring bills, occurrences, savings goals, and loans | planning |
| Twelve-month cash-flow, in-app reminders, and full safe-to-spend | planning |
| Planning records in account export and deletion | planning |
| On-demand recurrence detection, accept, and dismiss | recurrence-detect |
| Recurrence dismissals in account export and deletion | recurrence-detect |
| On-demand snowball and avalanche payoff planners | loan-payoff |
| Card payoff terms in account export and deletion | loan-payoff |
| Named goal and retirement scenarios with browser Monte Carlo | long-term-planning |
| Long-term scenarios in account export and deletion | long-term-planning |
| Manual portfolios, FIFO lots, stored prices, and posted investment trades | investments |
| Investment records in account export and deletion | investments |
| Business profiles, dedicated account links, clients, cash-basis invoices, and mileage | business |
| Business records in account export and deletion | business |
| Merchants, rules, suggestions, reclassification, health score, insights, and rule-based assistant | intelligence |
| Intelligence records in account export and deletion | intelligence |
| Filtered report tables, charts, heatmap, comparison, and CSV or JSON report downloads | reporting |
| PDF and XLSX downloads of the filtered overview report | report-downloads |
| Personal workspaces, empty households, invitations, roles, comments, and workspace-scoped books | household |
| Hashed API keys, versioned ledger API, HMAC webhooks, and OpenAPI docs | developer-platform |

## Product brief

| Id | Feature | Research | Implementation |
| --- | --- | --- | --- |
| A1 | Zero-based / envelope budgeting | FEASIBLE | budgeting |
| A2 | Category and rollover budgeting | FEASIBLE | budgeting |
| A3 | Flex and safe-to-spend planning | FEASIBLE | planning |
| A4 | Watchlists and tags | FEASIBLE | budgeting |
| A5 | Multi-currency support | CONDITIONAL | fx covers the manual catalogue, user-entered rates, and conversion; ledger posts with stored FX snapshots; automatic reference-rate feeds remain not started |
| B1 | Automated bank aggregation | FUTURE | excluded |
| B2 | File imports and exports | FEASIBLE | import-export covers CSV mapping, OFX, QFX, QIF, CAMT.053, MT940, and CSV or JSON download; spreadsheet-import covers mapped XLSX through the same preview and commit path; XLS fails closed because the verified library does not document XLS read; PDF import remains deferred |
| B3 | Migration tools | FEASIBLE | third-party-migration covers Actual Budget zip and Firefly III CSV migration into an empty workspace, with unsupported fields reported |
| B4 | Double-entry bookkeeping | FEASIBLE | ledger |
| B5 | Transaction management | FEASIBLE | ledger |
| B6 | Rules engine and categorisation | FEASIBLE | intelligence |
| C1 | Recurring bills and subscriptions | FEASIBLE | planning covers user-entered weekly, monthly, and yearly bills; recurrence-detect covers user-approved history detection of posted expenses, transfers, and card payments; unused-subscription claims remain deferred |
| C2 | Short-term cash-flow projections | FEASIBLE | planning |
| C3 | Long-term planning and simulations | FEASIBLE | long-term-planning |
| C4 | Savings goals and loan tracking | FEASIBLE | planning covers goals, contributions, and each loan's own schedule; loan-payoff covers snowball and avalanche planners |
| D1 | General asset and liability tracking | FUTURE | excluded |
| D2 | Portfolio and investment analytics | CONDITIONAL | investments covers manual portfolios, FIFO lots, dividends, fees, stored prices, realised and unrealised gains, allocation, and numeric TWR/MWR; live CSE prices and charts remain not started |
| D3 | Integrated financial services | FUTURE | excluded |
| D4 | Side-hustle and business finance | CONDITIONAL | business covers profiles, dedicated linked accounts, clients, cash-basis invoices, mileage, numeric P&L, and labelled tax estimates; tax estimates stay CONDITIONAL on sourced rates |
| E1 | Household collaboration | FEASIBLE | household covers personal workspaces, empty households, invitations without claimed email delivery, owner/administrator/editor/viewer roles, comments, and workspace-scoped books; invite mail stays CONDITIONAL |
| E2 | Conversational assistant | CONDITIONAL | intelligence covers the rule-based assistant; generative answers remain unavailable |
| E3 | Financial health score | FEASIBLE | intelligence |
| E4 | Reporting and visual analytics | FEASIBLE | reporting covers date, account, category, and tag filters, numeric tables, category chart, daily expense heatmap, prior-range comparison, reused budget, planning, investment, and business figures, and CSV or JSON downloads; report-downloads adds PDF and XLSX of the filtered overview, and all four download controls use the selected workspace and applied filters |
| E5 | Self-hosting, security, and APIs | FEASIBLE | foundation covers self-host plumbing; identity covers accounts, sessions, and auth rate limits; developer-platform covers hashed API keys, the versioned ledger API, HMAC webhooks, and OpenAPI docs; hardening adds encrypted backups and verified local restoration, a production container, and Cloudflare Workers using PostgreSQL; hosted deployment remains pending authorisation, Actual Budget migration is unsupported on Workers, and circle onboarding remains blocked until legal review |

## Platform

| Requirement | Implementation |
| --- | --- |
| Zero-cost local and Docker path | foundation |
| Cloudflare Free config, undeployed | foundation |
| Custom domain | not required |
| Independent tested backups | not started |
| English UI with later i18n | identity stores International English; translation files are not started |
| Sample data only in a demo environment | foundation has no sample financial data |

Automated bank aggregation and general asset and liability tracking remain excluded from V1.
