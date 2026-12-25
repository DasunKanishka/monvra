# Changelog

## [Unreleased]

### Added

- Research baseline: capability map, feasibility, Sri Lanka ecosystem notes, free infrastructure, architecture, and data model.
- Foundation workspace with pnpm, TypeScript, ESLint, Prettier, and Vitest.
- Host-independent domain package with integer minor-unit money and a persistence port.
- Hono health API with env validation, structured redacted logs, and security headers.
- PostgreSQL adapter, foundation migrations, and Docker Compose for local self-hosting.
- D1 and file-store adapter plumbing, plus Wrangler config for a free `workers.dev` hostname and static assets from the web build.
- Design tokens, light and dark themes, and base Button, Input, loading, empty, and error states.
- App shell with honest unavailable states, API health, and an AGPLv3 Corresponding Source offer.
- PWA manifest and service worker for the installable shell. Offline ledger sync is not claimed.
- Repository docs, AGPLv3 licence text, and privacy/security drafts marked for legal review.
- Identity on the local and Docker path: registration, HTTP-only session cookies, mandatory TOTP, backup codes, passkeys that still require the second factor, session list and revoke, password change, profile preferences, identity export, and password-confirmed account deletion.
- Better Auth rate limiting for registration, login, and TOTP. Turnstile is required only when both Turnstile keys are configured. Missing keys are a documented bot-protection gap.
- Local operator recovery for unlock, TOTP reset, and password reset. Email delivery is not claimed.
- The PWA service worker does not cache `/api/*` or `/health`.
- Manual FX: ISO 4217 catalogue with cited minor-unit exponents, per-user append-only rate history, integer-ratio conversion, and immutable snapshots. Rates stay user-entered. Automatic CBSL or paid FX feeds are not included.
- FX endpoints require an enrolled TOTP session and filter by owner. Preference currency must be a catalogue code. Account export includes FX rates and snapshots; deletion removes those rows.
- Signed-in rate-book and conversion surfaces. Ledger, imports, budgets, and reports remain unavailable.
- Owner-scoped ledger: financial accounts, posting categories, balanced journals, derived balances, transfers, splits, card payments, opening balances, refunds, reversals, cross-currency posting with stored FX snapshots, and reconciliation that does not invent entries.
- Ledger audit events for account create, posting, reversal, and reconciliation finish. Account export includes the owner’s books. Password-confirmed deletion removes those ledger rows.
- Signed-in accounts, transactions, and reconciliation surfaces, plus local unposted drafts that do not change posted balances. Imports, budgets, and reports remain unavailable.
- Statement import for CSV with per-file column mapping, plus OFX, QFX, QIF, CAMT.053, and MT940. Preview does not change balances. Commit posts same-currency income or expense journals. Duplicate fingerprints are skipped. A committed batch reverses with reversing journals.
- CSV and JSON downloads of posted transactions, account export of import batches, password-confirmed deletion of those records, and deletion of raw statement files after commit or discard.
- Monvra JSON restore into an empty owner workspace. Restore does not invent sample books or overwrite a workspace that already has accounts.
- Signed-in import surface. Budgets and reports remain unavailable. PDF import, spreadsheet import, bank aggregation, and Actual or Firefly migration are not included.
- Owner-scoped budget periods, envelopes mapped to expense categories, integer allocations and transfers that do not write journals, spent and remaining derived from posted ledger rows, rollover on period close, tags, watchlists, and in-app overspend or watchlist alerts.
- Budget records in account export and password-confirmed deletion. Audit events record allocation, transfer, and period close without writing amounts, payees, or tag names into routine logs.
- Signed-in budget surface with bounded safe-to-spend. Bills, loans, and savings goals wait for planning. Reports remain unavailable. Email alerts, sample budgets, and full safe-to-spend are not included.
- Owner-scoped recurring bills, unpaid or skipped occurrences, savings goals, loan schedules, 12-month cash-flow projections, in-app due reminders, and full safe-to-spend. Linking a posted payment does not write a journal. Creating a commitment does not change derived account balances.
- Planning records in account export and password-confirmed deletion. Audit events record bill, goal, loan, link, and skip changes without writing payees, notes, balances, or commitment names into routine logs.
- Signed-in planning surface. Reports remain unavailable. History detection, auto-posting, email reminders, Monte Carlo simulations, and sample schedules are not included.
- Owner-scoped manual portfolios, user-defined securities, append-only manual and CSV prices, FIFO lots, and buy, sell, cash dividend, cash fee, and split records. Cash-moving investment events post balanced journals. Recording a price writes no journal. Market value stays distinct from posted cash.
- Investment records in account export and password-confirmed deletion. Audit events record portfolio, price, and trade changes without writing security names, tickers, quantities, prices, balances, or notes into routine logs.
- Signed-in investments surface. Reports remain unavailable. Live CSE prices, charts, trade execution, and sample portfolios are not included.
- Owner-scoped business profiles, dedicated cash or bank account links, clients, cash-basis invoices, and mileage logs. Creating or sending an invoice writes no journal. An invoice becomes paid only after a matching posted income row is linked. Mileage stays a log until a reimbursement is posted. Numeric P&L reads posted activity on linked accounts. Tax figures are labelled estimates and stay unavailable without a sourced rate table.
- Business records in account export and password-confirmed deletion. Audit events record business, client, invoice, mileage, and tax-table changes without writing business names, client names, invoice notes, mileage purposes, balances, or notes into routine logs.
- Signed-in business surface. Reports remain unavailable. Invoice email, automated filing, charts, and sample clients are not included.
- Owner-scoped merchants, aliases, categorisation rules, unapplied suggestions, merchant links, and posted category reclassification. Creating a merchant or rule writes no journal. Accepting a merchant keeps the original raw description and leaves balances unchanged. Accepting a posted category writes a reclassification journal, updates the category used by budget spent, and leaves cash, bank, and card balances unchanged. Import preview may show a proposed merchant or category; commit posts only the values the user kept.
- Labelled health-score factors, deterministic insights, and a rule-based assistant over local posted, budget, and planning figures. Generative answers stay unavailable. Intelligence records are included in account export and removed on password-confirmed deletion. Audit events record merchant, rule, correction, and snapshot changes without writing payees, raw descriptions, merchant names, rule text, assistant questions, balances, or notes into routine logs.
- Signed-in intelligence surface. Reports remain unavailable. Charts, generative answers, auto-applied rules, sample merchants, and sample rules are not included.
- Owner-scoped derived reports: inclusive date, account, category, and tag filters; current-month default in the user's timezone; income, expense, and net; spend by category with uncategorised spend listed separately; a daily expense heatmap; and a prior equal-length range comparison. Transfers, card payments, opening balances, reversed rows, and `excludedFromReport` rows stay out of income and expense. Refunds reduce expense. Converted totals use the journal FX snapshot. A missing snapshot lists that amount as unconverted and omits it from converted totals.
- Budget, cash, investment, and business report kinds reuse the figures those modules already compute. Posted cash stays distinct from projected cash. A missing source figure leaves that report unavailable. A report read or download writes no journal and changes no derived balance.
- Signed-in reports surface with numeric tables beside the category chart, heatmap, and comparison. CSV and JSON downloads of the current filtered report. Household remains unavailable. PDF and XLSX downloads, a charting library, merchant filters, saved report definitions, household reports, and sample charts are not included.
