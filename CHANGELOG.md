# Changelog

## [Unreleased]

### Added

- Private production pilot: validated production configuration, HTTPS authentication origins and passkeys, owner-only registration, and blocked household invitations until legal review.
- Production container serving the web app and API together, persistent Compose volumes, and Cloudflare Workers using PostgreSQL.
- Transactional migrations, encrypted daily and pre-upgrade backups, retention, optional S3-compatible storage, restore into a separate database, and owner warnings for failed or overdue backups.
- Persistent pending imports in PostgreSQL with seven-day expiration, complete account export and deletion, and separate database role instructions.
- Security headers, origin checks, request-size and rate limits, secure webhooks, and structured request logs.
- Deployment, recovery, pilot-readiness, and incident-response runbooks.
- Copyright notice in `NOTICE` and the README, stating version 3 of the licence or any later version.
- Third-party notices: the web build lists the licence and notice files of every production dependency in `third-party-notices.txt`, linked beside the source offer. The Docker image carries `NOTICE` and the PostgreSQL client notice.
- `TRADEMARKS.md`: the licence covers the code, and a modified version shared with others needs its own name and logo. Draft for legal review.

### Changed

- The source link in the app shell points to the commit the app was built from and shows it, and says when the build had local changes. Someone running a modified copy can point the link at their own source with `MONVRA_SOURCE_URL`. Docker builds take the commit from `MONVRA_SOURCE_COMMIT`.
- Contributions from anyone other than the maintainer now need a contributor licence agreement, so the project can be licensed commercially later. The agreement is a draft, and outside pull requests are not merged until it has had legal review.
- Local transaction drafts are scoped to the signed-in user and selected workspace.
- The Reports screen loads all report views in one request.
- Improved accessibility across authentication, financial, and collaboration screens; browser tests use an isolated database.

### Security

- Statement import and the assistant no longer stall on crafted input. A CAMT.053 file at the 512,000-character limit, or an assistant question padded with spaces, could keep the server busy for minutes.
- gitleaks scans staged changes before each commit and every commit in CI. API tests generate their secrets when they run instead of committing realistic-looking values.

### Earlier additions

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
- Personal and household workspaces. Every enrolled user keeps a private personal workspace. Creating a household opens an empty shared workspace and does not copy personal books. Existing financial rows keep the acting user id and gain `workspaceId`, then backfill to that owner's personal workspace. A missing `X-Monvra-Workspace` header uses the personal workspace.
- Household invitations, roles, and comments. An owner or administrator can invite a role with a 7-day expiry, copy the accept token once, and the matching enrolled invitee can accept. Monvra stores only the token hash, does not send invite email, and does not claim delivery. Owner, administrator, editor, and viewer permissions are enforced on the server. A viewer can read household books, reports, and comments and cannot write. Editors, administrators, and the owner can add transaction comments. A stale household write returns 409 with the current record.
- Workspace-scoped ledger, import-export, budgeting, planning, investments, business, intelligence, and reporting. One member cannot read another member's personal books. Combined reports that mix members' personal books stay unavailable. Account export includes memberships and household records the user is allowed to read. Password-confirmed deletion is refused while the user owns a household that still has other members. Removing a member or deleting a household leaves other members' personal workspaces intact.
- Signed-in Household surface with workspace switcher, empty household state, invite copy, role labels, comments, and viewer restrictions. Developer-platform remains unavailable. Sample households, invite mail, copied personal books, API keys, and conflict-free household sync are not included.
- Hashed, scoped, revocable API keys and a versioned `/api/v1` ledger API. The plaintext key is shown once. Later reads show the prefix. A `ledger:read` key can list accounts, categories, transactions, and derived balances and cannot post. A `ledger:write` key posts and reverses through the existing ledger path. Session cookies are not accepted on `/api/v1` financial routes. Public V1 honours `X-Monvra-Workspace` and membership.
- HMAC webhooks for `transaction.posted` and `transaction.reversed`. The signing secret is shown once. Private, link-local, and metadata URLs are refused. Failed deliveries are recorded and retried on local Node and Docker. Reliable Workers delivery is not claimed.
- Versioned OpenAPI docs at `GET /api/v1/openapi.json`. Account export includes key and webhook metadata without hashes or secrets. Password-confirmed deletion removes that user’s keys and webhooks.
- Signed-in Developer-platform surface with empty key and webhook lists, copy-once secrets, revoke, disable, and a docs link. Later-module public routes, OAuth apps, a paid gateway, sample keys, independent backups, and production deploy are not included.
- XLSX statement import on the existing preview, mapping, duplicate-skip, commit, and reverse path. The signed-in import surface lists worksheets and maps date, amount, and description columns. Preview writes no journal. Raw workbook bytes stay in the temporary statement store until commit or discard, then are deleted. XLS, encrypted, macro-bearing, and oversized workbooks fail closed. PDF statement import stays unclaimed.
- Spreadsheet parser values `xls` and `xlsx` on PostgreSQL, with matching D1 SQL. No sample batches are inserted. Remaining later modules are third-party migration, recurrence detection, loan payoff, long-term planning, report downloads, and hardening.
- Actual Budget zip and Firefly III CSV migration into an empty selected workspace. Preview maps accounts, transactions, categories, budgets, tags, and opening balances and reports unsupported fields without writing a journal. Commit posts ordinary ledger and budget records. Raw migration bytes are deleted after commit or discard. Encrypted, incomplete, unreadable, and oversized uploads fail closed.
- Migration batch tables on PostgreSQL, with matching D1 SQL. No sample batches are inserted. Remaining later modules are recurrence detection, loan payoff, long-term planning, report downloads, and hardening.
- User-approved recurrence detection from posted expenses, transfers, and card payments. Detection runs on demand from Planning, requires at least three exact-amount posts with one weekly, monthly, or yearly cadence, writes no journal, and creates no bill. Accepting a candidate creates an ordinary bill through the existing planning path and leaves past posts unlinked. Dismissing a candidate stores the dismissal until the matching evidence set changes. A viewer can read candidates and cannot accept or dismiss.
- Recurrence dismissal tables on PostgreSQL, with matching D1 SQL. No sample dismissals are inserted. Account export includes dismissals. Password-confirmed deletion removes them. Remaining later modules are loan payoff, long-term planning, report downloads, and hardening.
- On-demand snowball and avalanche payoff planners for outstanding planning loans and outstanding credit cards. The user stores card APR, minimum payment, and next due date, enters a monthly extra, and reads both strategies on Planning. A planner run writes no journal, changes no remaining principal, and rewrites no unpaid schedule row. Mixed currencies and missing card terms fail closed. A viewer can read a plan and cannot save card terms.
- Card payoff term tables on PostgreSQL, with matching D1 SQL. No sample terms are inserted. Account export includes card terms. Password-confirmed deletion removes them. Remaining later modules are long-term planning, report downloads, and hardening.
- Named goal and retirement scenarios on Planning. The API persists scenario inputs and seed and returns an authorised snapshot. The browser runs 1,000 seeded monthly paths and shows 10th, 50th, and 90th percentiles plus calculated 10th-percentile suggestions. A save or run writes no journal, changes no remaining principal, and does not change cash-flow or safe-to-spend. Missing FX, missing assumptions, missing card terms, thin history without overrides, or an end date more than 50 years away fail closed. Historical fill of return and volatility is labelled past performance.
- Long-term scenario tables on PostgreSQL, with matching D1 SQL. No sample scenarios are inserted. Account export includes scenarios. Password-confirmed deletion removes them. Remaining later modules are report downloads and hardening.
- PDF and XLSX downloads of the filtered overview report for enrolled workspace members, including viewers. PDF includes formatted currencies, a category spending chart, and Latin, Sinhala, and Tamil names. XLSX provides five sheets with numeric amounts and exact minor units. Files are generated locally and are not stored. Hardening remains the next module. PDF statement import remains unavailable.
- Fixed all Reports download controls so CSV, JSON, PDF, and XLSX use the selected workspace and the last successfully applied filters. CSV and JSON file contents remain unchanged.
