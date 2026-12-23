# Capability Map: Monvra V1

Status: approved  
Approved: 2026-12-22  
Intent: `docs/intent/monvra.md`

| Module id          | Responsibility                                                                          | Depends on                                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| research           | Feasibility, Sri Lanka financial ecosystem, free infrastructure, architecture decisions | —                                                                                                                                               |
| foundation         | Repo structure, design system, app shell, Docker, deploy config, security foundations   | research                                                                                                                                        |
| identity           | Registration, login, sessions, 2FA, recovery, profile, locale and currency preferences  | foundation                                                                                                                                      |
| fx                 | Currencies, rate history, manual rates, user overrides, conversion snapshots            | identity                                                                                                                                        |
| ledger             | Accounts, double-entry journals, transactions, transfers, splits, reconciliation, audit | identity, fx                                                                                                                                    |
| import-export      | Statement import, mapping, dedupe, reversible batches, CSV/JSON export, migration       | ledger                                                                                                                                          |
| budgeting          | Envelopes, category budgets, rollover, tags, watchlists, safe-to-spend                  | ledger                                                                                                                                          |
| planning           | Recurring bills, cash-flow forecasts, savings goals, loans, long-term simulations       | ledger                                                                                                                                          |
| investments        | Manual portfolios, lots, dividends, performance, benchmarks                             | ledger, fx                                                                                                                                      |
| business           | Business profiles, clients, invoices, mileage, P&L, tax estimates                       | ledger                                                                                                                                          |
| intelligence       | Rules, merchant normalisation, categorisation, health score, insights, assistant        | ledger, budgeting, planning                                                                                                                     |
| reporting          | Filters, charts, heatmaps, downloadable reports                                         | ledger, budgeting, planning, investments, business                                                                                              |
| household          | Workspaces, invites, roles, shared budgets and goals, comments                          | identity, ledger, budgeting                                                                                                                     |
| developer-platform | Versioned REST API, API keys, webhooks, API docs                                        | identity, ledger                                                                                                                                |
| hardening          | Security tests, accessibility, backup/recovery, production config, pilot readiness      | foundation, identity, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform |

Build order:  
`research` → `foundation` → `identity` → `fx` → `ledger` → `import-export`, `budgeting`, `planning`, `investments`, `business` → `intelligence`, `reporting`, `household`, `developer-platform` → `hardening`

PWA and offline drafts live in `foundation` and `ledger`. Automated bank aggregation and general asset & liability tracking stay out of V1, with ledger and provider boundaries left open for later.
