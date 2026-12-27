# Architecture

Status: chosen for V1  
Module: `research`  
Spec: `spec/SPEC-research.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Date: 2026-12-22

## Purpose

Describe the component boundaries, infrastructure, and deployment model. Both production runtimes are prepared; deployment requires separate authorisation.

## Principles

- Financial accuracy, security, privacy, and ledger integrity outrank hosting convenience.
- The financial domain does not import Cloudflare, D1, R2, or Hono types.
- Zero-cost cloud operation is allowed only within current free quotas.
- Free-tier operation, production-grade reliability, and unlimited scalability are different claims. V1 claims only the first, and only while quotas and terms hold.
- A custom domain is optional for hosting.
- Automated bank aggregation and general asset tracking stay outside V1, behind stable boundaries.

## System context

```
Browser / PWA
    │  HTTPS
    ▼
Static frontend  ──REST──►  API
                              │
                              ├── identity / sessions
                              ├── financial domain
                              │     ├── ledger
                              │     ├── fx
                              │     ├── budgeting
                              │     ├── planning
                              │     ├── investments
                              │     └── business
                              ├── import / export
                              ├── reporting
                              ├── intelligence adapters
                              └── infrastructure adapters
                                    ├── database
                                    ├── files
                                    ├── email
                                    └── jobs
```

## Component boundaries

| Component               | Responsibility                                                          | Depends on                          |
| ----------------------- | ----------------------------------------------------------------------- | ----------------------------------- |
| Frontend                | Premium web UI, PWA shell, local drafts, browser-side heavy calculation | REST API                            |
| API                     | Authn/authz, validation, idempotency, versioning                        | Domain services                     |
| Financial domain        | Money, journals, invariants, workspace rules                            | Persistence port                    |
| Accounting engine       | Double-entry posting, balances, reconciliation                          | Domain                              |
| Budgeting engine        | Envelopes, rollover, safe-to-spend                                      | Ledger balances and allocations     |
| Import/export           | Parsers, mapping, dedupe, reversible batches, full export               | Ledger                              |
| Reporting               | Aggregations and downloads                                              | Ledger and domain modules           |
| Intelligence            | Rules, categorisation, health score, assistant                          | Domain queries; optional AI adapter |
| Infrastructure adapters | PostgreSQL, database/filesystem files, email, cron                                 | Host environment                    |

Household permissions are enforced in the API and domain, not only in the UI.

## Cloud deployment

Both deployment runtimes use PostgreSQL 16 or a compatible newer version. The portable Docker container is recommended for the zero-cost pilot. Cloudflare Workers are also prepared for deployment. Neither has been deployed.

- The Docker container and Cloudflare Workers each serve the built frontend and API from one origin.
- Cloudflare can use Neon Free PostgreSQL and a free `*.workers.dev` hostname.
- Production stores pending import and migration files in PostgreSQL.
- Turnstile is optional on registration and login.
- The Worker cron expires abandoned pending files. Docker runs scheduled encrypted backups; cloud hosts that sleep use an external backup scheduler.
- Monte Carlo runs in the browser.

Workers Free limits, checked 2026-12-26, include 100,000 requests/day and 10 ms CPU per invocation. Actual Budget migration is unsupported on Workers. See [Cloudflare feasibility](../research/CLOUDFLARE-FEASIBILITY.md).

If a quota is exhausted, the API fails closed with a clear warning. It does not invent balances or drop posted journals.

No paid plan, spending-based overage, or pay-as-you-go setting is enabled without explicit authorisation.

## Docker self-hosting

The same frontend and API run under Docker Compose.

- Database: PostgreSQL in a named volume
- Files: PostgreSQL in production; local filesystem available for development
- Configuration: environment variables
- Migrations: explicit, transactional upgrades with a backup before changing an existing database
- Backup: encrypted daily backups and restoration into a separate empty database

Self-hosting exists so the product is not trapped on one vendor. The same encrypted backup moves an installation between Docker and Cloudflare Workers.

## Data and money flow

1. User or import creates a transaction command.
2. Domain validates workspace permission, currency, and split totals.
3. Accounting engine builds a balanced journal and FX snapshots.
4. Persistence adapter commits the journal atomically.
5. Budgets, safe-to-spend, forecasts, and reports read posted data plus allocations and schedules.
6. Projections never write posted balances.

## Security and privacy

- TLS on the hosted app.
- Secure HTTP-only cookies, CSRF protection where cookies are used, input validation, output encoding, CSP.
- Password hashing, TOTP, session revocation, rate limiting, Turnstile.
- Authorization checks on every financial and household endpoint.
- Logs exclude transaction descriptions, balances, tokens, and credentials.
- No advertising or third-party behavioural tracking.
- Account export and deletion are product requirements.
- Privacy policy and terms remain drafts for legal review before circle onboarding.
- PDPA Parts I and III commence on 1 January 2027. This architecture is not legal clearance.

## Email and recovery

Outbound mail to other users is CONDITIONAL on a verified sending domain. Until that is authorised, the architecture still supports TOTP backup codes and authenticated recovery, and it surfaces the email limitation instead of claiming delivery.

## Offline and sync

The PWA can store local drafts in IndexedDB. Sync to the server is explicit. Multi-user household data can conflict; the design requires conflict detection and user-visible resolution. It does not claim seamless conflict-free collaboration.

## Backups and durability

- Encrypted full-database backups run daily and before upgrades with pending migrations.
- Restore writes only to a separate empty database and removes sessions and pending authentication challenges.
- Users can export their full Monvra history.
- This is not bank-grade availability or durability.

## Future boundaries

- `BankProvider` interface for later aggregation. V1 implementation is a no-op plus file import.
- Asset valuation module can later post valuation journals without changing current account and loan entities.
- AI provider interface accepts local rules now and a user-supplied or later free model later.

## What V1 does not deploy

- Paid hosting, paid database, paid AI, or paid market data
- Vercel Hobby
- Automated bank connections
- General net-worth asset tracking
- Trade execution
- Sample data inside a real user's books
