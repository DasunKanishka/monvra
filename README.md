# Monvra

Monvra is a personal financial intelligence platform for Sri Lanka. This repository currently contains the approved research baseline, the runnable foundation, the identity module, a manual FX module, a ledger module, an import-export module, a budgeting module, a planning module, an investments module, a business module, an intelligence module, a reporting module, a household module, a developer-platform module, a spreadsheet-import module, a third-party-migration module, a recurrence-detect module, a loan-payoff module, a long-term-planning module, and a report-downloads module: currency catalogue, per-user rate history, conversion snapshots, owner-scoped accounts and journals, statement import, CSV and JSON downloads, Monvra JSON restore, budget periods, envelopes, allocations, tags, watchlists, recurring bills, cash-flow projections, savings goals, loans, user-approved recurrence detection, snowball and avalanche payoff planners, named goal and retirement scenarios with browser-side seeded Monte Carlo, manual portfolios, FIFO lots, user-entered prices, business profiles, clients, invoices, mileage, merchants, categorisation rules, health-score factors, local insights, a rule-based assistant, filtered report tables, charts, a daily-spend heatmap, personal and household workspaces, invitations, roles, transaction comments, hashed API keys, a versioned ledger API, HMAC webhooks, OpenAPI docs, registration, login, TOTP, passkeys, sessions, preferences, export, deletion, and local operator recovery.

The signed-in shell can open accounts, transactions, reconciliation, imports, budgets, planning, investments, business, intelligence, reports, Household, Developer-platform, the FX rate book, and the conversion form. Envelope allocations do not change account balances. Spent and remaining follow posted ledger rows. Scheduled bills, goals, and loans do not write journals. Full safe-to-spend lists its terms and subtracts unpaid bills, loan payments, and planned goal contributions that are not already reserved in a linked envelope. Projected cash stays distinct from posted balances. An enrolled user can run recurrence detection on Planning. Detection reads posted expenses, transfers, and card payments and suggests a bill only after at least three matching exact-amount posts with one weekly, monthly, or yearly cadence. Detection writes no journal and creates no bill. Accepting a candidate creates an ordinary bill through the existing planning path and leaves past posts unlinked. Dismissing a candidate stores the dismissal until the matching evidence set changes. An enrolled user can store credit-card payoff terms, enter a monthly extra, and read both snowball and avalanche plans on Planning. A planner run writes no journal, changes no remaining principal, and does not rewrite unpaid schedule rows. Mixed-currency debts and outstanding cards with missing terms fail closed. An enrolled user can save a named goal or retirement scenario on Planning, run 1,000 seeded monthly paths in the browser, and read 10th, 50th, and 90th percentile results plus calculated 10th-percentile suggestions. A scenario save or run writes no journal, changes no remaining principal, and does not change cash-flow or safe-to-spend. Missing FX, missing required assumptions, missing card terms, thin posted history without overrides, or an end date more than 50 years away fail closed. Historical fill of return and volatility is labelled past performance. Results are simulations, not guarantees and not advice. Income, refunds, opening balances, varying amounts, and unused-subscription claims stay out. Buys, sells, cash dividends, and cash fees post journals against the settlement account. Recording a price writes no journal. Holding market value stays distinct from posted cash. Creating or sending an invoice writes no journal. An invoice becomes paid only after a matching posted income row is linked. Mileage stays a log until a reimbursement is posted. Tax figures are labelled estimates and stay unavailable without a sourced rate table. Creating a merchant or rule writes no journal. Suggestions stay unapplied until accepted. Accepting a merchant keeps the original raw description. Accepting a posted category writes a reclassification journal and leaves cash, bank, and card balances unchanged. The health score lists labelled factors and stays unavailable when no factor can be computed. Assistant answers are calculated local figures. Generative answers stay unavailable. A report reads posted and already-computed figures. It writes no journal and does not change a derived balance. The default report range is the current calendar month in the user's timezone. Income and expense omit transfers, card payments, opening balances, reversed rows, and rows marked excluded from reports. Refunds reduce expense. Uncategorised spend is listed separately. A missing journal FX snapshot lists that amount as unconverted. Each chart has a numeric table of the same integer figures. The signed-in user can download the current filtered report as CSV, JSON, PDF, or XLSX. The PDF is an A4 document with formatted currencies, a category spending chart, and tables supporting Latin, Sinhala, and Tamil names. The XLSX workbook has separate sheets for the summary, categories, daily expenses, previous-period comparison, and unconverted amounts, with numeric amounts and exact minor units. PDF and XLSX support date ranges of up to 3,660 days. All four Reports download controls use the selected workspace and the filters of the last successfully loaded overview. Workspace viewers can also download reports. The UI does not invent balances, transactions, charts, market rates, sample budgets, sample schedules, sample portfolios, sample clients, sample merchants, sample rules, or sample report rows. Automatic FX feeds, including CBSL ingestion, are not part of this build. Live CSE prices are not part of this build. PDF statement import is not part of this build. XLSX statement import is available on the existing preview and commit path. XLS import fails closed. Every enrolled user keeps a private personal workspace. Creating a household opens an empty shared workspace and does not copy personal books. The selected workspace is sent as `X-Monvra-Workspace`. A missing header uses the personal workspace. Roles are owner, administrator, editor, and viewer. An owner or administrator can invite a role and copy the accept token once. Invitations expire after 7 days. Monvra does not send invite email and does not claim that an invite email was delivered. The matching enrolled invitee can accept. An editor can post household records. A viewer can read household books, reports, and comments and cannot write. Comments belong to a household transaction. A stale household write is rejected. Switching back to personal books hides household figures. The first-party web app keeps session `/api` routes. Public V1 is ledger-only under `/api/v1` and authenticates with a hashed, scoped, revocable bearer key. A `ledger:read` key can list accounts, categories, transactions, and derived balances. A `ledger:write` key can post and reverse through the existing ledger path. A session cookie is not a public V1 financial credential. A missing workspace header uses the key owner's personal workspace. A key cannot exceed the owner's workspace rights. Webhooks are HMAC-signed for `transaction.posted` and `transaction.reversed`. Unsafe webhook URLs are refused. Delivery is best-effort on local Node, Docker, and Cloudflare Workers. `GET /api/v1/openapi.json` describes the public contract. Creating a key, revoking a key, registering a webhook, or reading docs writes no journal. Auto-posting, email reminders, invoice email, automated tax filing, live market charts, merchant report filters, combined reports that mix members' personal books, generative assistant answers, later-module public routes, OAuth apps, a paid API gateway, amount bands, auto-scan, auto-link, sample suggestions, and sample scenarios are not part of this build.

Licence: `AGPL-3.0-or-later`. Network users can obtain the Corresponding Source from the running app and from this repository.

## Private pilot

Monvra is prepared for a private, owner-only pilot using either a portable Docker container or Cloudflare Workers. Both use PostgreSQL. The Docker container is recommended because Cloudflare Workers do not support Actual Budget migration and have CPU limits that affect password hashing and other operations. Nothing has been deployed. Production blocks circle onboarding and household invitations until legal review.

## Requirements

- Node.js 22.12 or later
- pnpm 10
- Docker, for the Compose path

A Cloudflare account is not required for local development. Creating an account, deploying, buying a domain, creating Turnstile widgets, or enabling a paid plan is ask-first.

## Quick start

```bash
pnpm install
```

Copy `.env.example` to a gitignored local file and fill in values on this machine only:

```bash
cp .env.example .env.local
```

`.env.example` contains keys only. Do not put values in it. The Node API loads `.env.development` and then `.env.local`. Existing process environment variables win. Docker Compose loads `.env.local` when that file exists, then overrides `DATABASE_URL` so the API reaches PostgreSQL as `db`. Keep one `BETTER_AUTH_SECRET` for both runtimes.

Example local values:

```bash
MONVRA_ENV=development
PORT=8787
DATABASE_URL=postgres://monvra:monvra@127.0.0.1:5432/monvra
BETTER_AUTH_SECRET=replace-with-a-local-secret-at-least-32-chars
BETTER_AUTH_URL=http://localhost:5173
```

`TURNSTILE_SECRET_KEY` and `TURNSTILE_SITE_KEY` are optional and must be set together. When they are absent, registration and login stay rate-limited and the UI records that the bot check is not configured.

Start PostgreSQL and the API with Compose, then the web app:

```bash
docker compose up --build
pnpm --filter @monvra/web dev
```

Or start the API and web app together after PostgreSQL is reachable:

```bash
pnpm dev
```

- Web app: `http://localhost:5173/`
- Design system gallery, in development only: `http://localhost:5173/design-system`
- API health: `http://127.0.0.1:8787/health`

Use `http://localhost` for passkeys. Chrome rejects WebAuthn on IP hosts, including `127.0.0.1`. Password sign-in still works on loopback addresses. The Vite development server rejects non-loopback Host headers.

`GET /health` returns `{ "ok": true, "service": "monvra-api", "persistence": "up" | "down" }`.

After registration, authenticator enrollment is required before the workspace opens. Password sign-in alone does not open the workspace when TOTP is enabled. Email reset is unavailable until a sending domain is authorised. The UI does not claim that a reset, verification, or invite email was delivered.

The Vite preview server keeps `script-src 'self'`, and adds Cloudflare Turnstile origins only when a site key is configured. The local Vite development server also allows the React Refresh inline preamble and the HMR websocket on the loopback hosts.

## Commands

| Command                                   | Purpose                                                                                                                                                                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                            | Install workspace dependencies                                                                                                                                                                                                                                        |
| `pnpm dev`                                | Start the local web app and API                                                                                                                                                                                                                                       |
| `pnpm --filter @monvra/web dev`           | Start the Vite app                                                                                                                                                                                                                                                    |
| `pnpm --filter @monvra/api dev`           | Start the Node API                                                                                                                                                                                                                                                    |
| `pnpm build`                              | Typecheck and build workspace packages                                                                                                                                                                                                                                |
| `pnpm lint`                               | ESLint                                                                                                                                                                                                                                                                |
| `pnpm format:check`                       | Prettier check                                                                                                                                                                                                                                                        |
| `pnpm typecheck`                          | TypeScript                                                                                                                                                                                                                                                            |
| `pnpm test`                               | Unit and component tests                                                                                                                                                                                                                                              |
| `pnpm test:e2e`                           | Playwright design system gallery, shell, FX, ledger, import, budget, planning, investments, business, intelligence, reporting, household, developer-platform, spreadsheet-import, third-party-migration, recurrence-detect, loan-payoff, and long-term-planning tests |
| `pnpm --filter @monvra/api test:worker`   | Local Cloudflare Worker checks with an isolated database                                                                                                                                                                                                              |
| `node apps/api/dist/operations.js backup` | Create and verify an encrypted database backup                                                                                                                                                                                                                        |
| `docker compose up --build`               | API and PostgreSQL                                                                                                                                                                                                                                                    |
| `docker compose down`                     | Stop Compose                                                                                                                                                                                                                                                          |

Local operator recovery, when email cannot be sent, is documented in `docs/deployment/DOCKER-DEPLOYMENT.md`.

## Architecture

- `apps/web` — React, Vite, Tailwind CSS v4, PWA shell
- `apps/api` — Hono API for Node and Cloudflare Workers
- `packages/domain` — host-independent money, currency catalogue, integer FX ratios, conversion, invoice totals, mileage, business P&L, tax estimates, merchant matching, categorisation rules, reclassification, health-score factors, insights, assistant queries, report inclusion, filters, heatmap dates, range comparison, fail-closed report conversion, workspace roles, invitation expiry, stale household revisions, API key scopes, webhook URL refusal, recurrence grouping with cadence windows, snowball and avalanche payoff simulation, and seeded long-term percentile paths
- `packages/infra-db` — PostgreSQL and D1 adapters, foundation, identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, household, developer-platform, spreadsheet-import, third-party-migration, recurrence-detect, loan-payoff, and long-term-planning migrations. Reports are derived and add no reporting table
- `packages/infra-files` — filesystem and R2 adapters
- `packages/config` — shared TypeScript config

`packages/domain` must not import Cloudflare, D1, R2, Hono, or React.

Identity migrations add Better Auth tables, including TOTP, passkeys, sessions, and rate-limit storage. FX migrations add the ISO catalogue, per-user rate history, and conversion snapshots. Ledger migrations add owner-scoped accounts, categories, journals, postings, transactions, reconciliation sessions, and audit events. Import-export migrations add owner-scoped batches and lines. Budgeting migrations add periods, envelopes, allocations, tags, and watchlists. Planning migrations add owner-scoped bills, occurrences, goals, contributions, loans, and loan payments. Investments migrations add owner-scoped portfolios, securities, prices, lots, and benchmark series. Business migrations add owner-scoped profiles, account links, clients, invoices, mileage, and tax-rate tables. Intelligence migrations add owner-scoped merchants, aliases, rules, merchant links, category corrections, and health-score snapshots. Household migrations add workspaces, memberships, invitations, comments, and `workspaceId` on existing financial tables, then backfill each existing row to that owner's personal workspace. Developer-platform migrations add hashed API keys, webhook endpoints, and webhook event logs. Recurrence-detect migrations add workspace-scoped dismissals. Loan-payoff migrations add workspace-scoped card payoff terms. Long-term-planning migrations add workspace-scoped scenario inputs and seed. Reports stay derived from posted and already-computed figures and insert no sample rows. No sample books, budgets, schedules, portfolios, clients, merchants, rules, report rows, households, keys, webhooks, dismissals, card terms, or scenarios are inserted.

Default locale is International English. Default timezone is `Asia/Colombo`. Default currency is `LKR`. Preference writes accept catalogue codes only. Changing primary currency stores a preference only. It does not convert or rewrite stored FX snapshots.

FX rates are entered by the signed-in user. History is append-only. Conversion keeps the original amount, stores an integer ratio, and fails closed when no usable rate exists.

Ledger books belong to the selected workspace. A missing workspace header uses the signed-in user's personal workspace. Account balances are derived from posted postings. Posted journals stay immutable; corrections reverse them. Refunds restore the original expense effect without rewriting history. Cross-currency posting stores the FX snapshot and fails closed when no usable rate exists. Reconciliation matches a statement balance and does not invent a balancing transaction. Unposted drafts stay on the device and do not change posted balances. Account export includes that user’s FX rates, snapshots, personal ledger records, import batches, budget records, planning records, recurrence dismissals, card payoff terms, long-term scenarios, investment records, business records, intelligence records, household memberships, household records that user is allowed to read, and key and webhook metadata without plaintext keys, hashes, or signing secrets. Password-confirmed deletion removes personal rows, including that user’s keys and webhooks. Deletion is refused while the user owns a household that still has other members.

Statement import accepts CSV with a per-file column map, plus OFX, QFX, QIF, CAMT.053, MT940, and XLSX. Spreadsheet import inspects worksheets, maps date, amount, and description columns, and reuses the same preview and commit path. Preview does not change balances. Commit posts same-currency income or expense journals. Duplicate fingerprints on that account are skipped. A committed batch reverses with reversing journals. Raw statement files and workbooks are deleted after commit or discard. XLS, encrypted, macro-bearing, and oversized workbooks fail closed. Posted transactions can be downloaded as CSV or JSON. A Monvra JSON books export can be restored only into an empty owner workspace. This path does not request bank credentials, import PDF statements, or invent sample books. An enrolled writer can migrate an Actual Budget export zip or Firefly III CSV set into an empty selected workspace. Preview maps accounts, transactions, categories, budgets, tags, and opening balances, lists unsupported rules, bills, goals, loans, and other fields, and does not change derived balances. Commit posts ordinary ledger and budget records and then deletes the raw upload. A workspace that already has a financial account rejects migration. PDF statement import remains unavailable.

Passwords are hashed with Better Auth `scrypt`. That cost is not weakened to fit the Workers Free 10 ms CPU cap. Docker and local Node remain the dogfood runtime if a future Worker cannot verify `scrypt` honestly.

Design tokens follow the local brand files in gitignored `resources/`. Logo SVGs used by the app live in `apps/web/public/brand/`. Brass is decorative: it does not meet WCAG text or focus contrast on cream.

The foundation UI uses shadcn-style Button and Input primitives with those tokens. The shadcn CLI registry was not added. Motion was licence-checked as MIT and is unused because the shell does not need animation.

Drizzle remains preferred from research. Both production runtimes use PostgreSQL through `pg`. The earlier D1 adapter remains in the repository but is not used for production. Drizzle is not on the 1.0 release candidate in this module.

## Deployment and docs

- Docker: `docs/deployment/DOCKER-DEPLOYMENT.md`
- Cloud deployment, not deployed: `docs/deployment/CLOUD-DEPLOYMENT.md`
- Backup and recovery: `docs/deployment/BACKUP-AND-RECOVERY.md`
- Pilot readiness: `docs/deployment/PILOT-READINESS.md`
- Incident response: `docs/deployment/INCIDENT-RESPONSE.md`
- Deployment verification: `docs/deployment/VERIFICATION.md`
- Accessibility audit: `docs/accessibility/AUDIT.md`
- Security model: `docs/security/SECURITY-MODEL.md`
- Privacy draft: `docs/security/PRIVACY-AND-COMPLIANCE.md`
- Feature status: `docs/FEATURE-CHECKLIST.md`

Pilot hosting is intended to stay within current free allowances. Free-tier terms can change. This is not a production launch. Legal review is required before inviting anyone beyond the product owner.

## Contributing

See `CONTRIBUTING.md`. Report security issues through `SECURITY.md`.

## Licence

Copyright (C) 2026 Dasun Kanishka.

Monvra is free software. You can redistribute it and modify it under the terms of the GNU Affero General Public License, version 3 or, at your option, any later version. It comes with no warranty. The terms are in `LICENSE` and the copyright notice is in `NOTICE`.

Monvra includes other free software. The web build writes each package's licence and notices to `third-party-notices.txt`, which the app links beside the source offer. The Docker image also keeps the font and PostgreSQL client notices in `/app/licenses`.

The licence covers the code, not the Monvra name and logo. See `TRADEMARKS.md` before you share a modified version.

## Source offer

Monvra is free software under the GNU Affero General Public License. If you use a deployed copy over a network, the app must offer the Corresponding Source at no charge.

The app shell shows a source link and the commit it was built from. By default the link points to that commit in `https://github.com/DasunKanishka/monvra`. If you run a modified copy, publish your version and set `MONVRA_SOURCE_URL` when you build, so the link leads to your source. See [Docker deployment](docs/deployment/DOCKER-DEPLOYMENT.md#source-link).
