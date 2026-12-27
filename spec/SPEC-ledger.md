# Spec: ledger — V1

Status: approved  
Approved: 2026-12-23  
Module: `ledger`  
Depends on: `identity`, `fx`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns financial accounts, the chart of accounts, double-entry journals, postings, user-facing transactions, transfers, splits, credit-card payments, opening balances, refunds and reversals, posting categories, reconciliation sessions, audit events, account balances derived from posted postings, ledger export and deletion, and local unposted transaction drafts. Budget allocations, tags, watchlists, statement-file import, recurring schedules, reports, households, and API keys belong to later modules. FX rates and conversion snapshots already exist; this module cites them when posting, and does not add a live rate provider.
2. Ledger records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Tables keep a user owner now and must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts empty of financial accounts, transactions, and balances. The module may create system ledger accounts required for posting: opening-balance equity, FX clearing, exchange-difference income, exchange-difference expense, uncategorised income, and uncategorised expense. It does not insert sample banks, sample transactions, or sample balances.
4. Money stays integer minor units. Posted amounts keep the original currency. A converted reporting amount is derived and never replaces the original. Cross-currency journals balance through FX clearing and exchange-difference accounts. A missing rate fails closed. Same-currency journals balance in that currency. Debits equal credits; a remainder is never dropped.
5. Posted journals are immutable. Corrections use reversing or compensating entries. Soft-delete or reverse; do not silently destroy history. Posting is atomic: a journal either fully commits or does not commit. Docker/PostgreSQL uses a SQL transaction. D1 SQL exists and uses `batch()` semantics, not `BEGIN`/`COMMIT`. Cloud deploy stays unrun.
6. A user-facing transaction is not the books. Creating, editing, reversing, splitting, or transferring writes or reverses journals. A transfer between two of the user's accounts is not income or expense. A credit-card payment is a transfer from a cash or bank asset to the card liability. Opening balances post against opening-balance equity. Split lines sum to the original amount in the original currency.
7. Categories in this module are posting targets mapped to income or expense ledger accounts, including optional groups and subcategories. Envelope and category budget amounts belong to `budgeting`. Tags belong to `budgeting`. Merchant normalisation and categorisation rules belong to `intelligence`.
8. Reconciliation matches existing posted transactions to a statement date and statement balance, records a reconciliation session, and can mark transactions cleared. It does not invent unposted income or expense to force a match. Parsing statement files belongs to `import-export`.
9. Multicurrency posting uses the FX module: latest manual or user-override rate on or before the transaction date, or a one-off user override. The journal stores the rate snapshot used. Primary-currency preference remains an identity field and does not rewrite posted amounts.
10. The product owner dogfoods on local Docker/PostgreSQL. This module does not deploy Cloudflare, buy a domain, or create a paid service. Work stays on `develop`. `master` stays protected.
11. Pilot recurring cost stays USD 0 / LKR 0. Offline drafts stay on the device until the user posts them. This module does not claim conflict-free household sync.
12. Account export includes this user's ledger records. Password-confirmed deletion removes them. Routine logs do not contain payees, notes, balances, or full posting payloads.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner real books before imports, budgets, or reports exist: open accounts, post balanced journals, record everyday transactions without losing original amounts, reconcile a statement balance, and keep an audit trail that later modules can trust.

The user of this module is the product owner, running Monvra locally first. Success means they can create accounts in more than one currency, post income, expense, transfer, split, card-payment, opening-balance, and refund entries, reverse a posted entry, reconcile an account, export and delete those books with the account, and still see honest unavailable states for imports, budgets, and reports. No sample financial data appears. A5 remains CONDITIONAL because automatic reference-rate ingestion is still out of V1.

## Tech Stack

Accepted from research, identity, FX, and ADR-003/004/006. No new hosted accounting service.

- Domain: existing `packages/domain` money, currency, and FX conversion, plus host-independent journal, posting, balance, and reconciliation rules
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by `/api/workspace`
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives; IndexedDB or an equivalent local store for unposted drafts
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library, no bank-aggregation SDK, no sample-data seeder for a real workspace.

Application dependencies must remain compatible with `AGPL-3.0-or-later`.

## Commands

Existing identity and FX commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → journal, posting, balance, split, transfer, and reconciliation rules
packages/infra-db/migrations/        → ledger SQL for Postgres and D1
apps/api/src/                        → ledger routes behind the enrolled-session gate
apps/web/src/                        → accounts, transactions, reconciliation, and draft surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `ledger_account`: owner user id, name, type (`asset` \| `liability` \| `equity` \| `income` \| `expense`), system flag, currency where the account is a user financial account, archived flag
- `financial_account`: owner user id, name, kind (`bank` \| `cash` \| `credit_card`), currency, backing `ledger_account` id, archived flag
- `category`: owner user id, name, kind (`income` \| `expense`), optional parent id, backing income or expense `ledger_account` id
- `journal_entry`: owner user id, date, status (`draft` \| `posted` \| `reversed`), source, memo, optional FX snapshot fields, created-at UTC
- `posting`: journal id, ledger account id, debit or credit, amount minor units, currency
- `ledger_transaction`: owner user id, journal id, financial account id, payee, notes, original amount and currency, category or split lines, transfer link, cleared flag, excluded-from-budget flag, excluded-from-report flag, reversed flag
- `reconciliation_session`: owner user id, financial account id, statement date, statement balance minor units and currency, status, created-at UTC
- `audit_event`: owner user id, actor, action, entity type, entity id, created-at UTC, no secrets

Account balances are the sum of posted postings on the backing ledger account. They are not stored as a second independent balance.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type PostingLine = {
  accountId: string;
  direction: 'debit' | 'credit';
  amount: Money;
};

export type JournalDraft = {
  date: string;
  memo: string;
  lines: PostingLine[];
};

export function assertBalancedJournal(journal: JournalDraft): void {
  // same-currency: debit minor units equal credit minor units
  // cross-currency: balance through FX clearing; never drop a remainder
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Do not persist `Number` floats.
- Reject a posted journal with fewer than two postings, a zero-amount posting, or mixed unsigned amounts that do not balance.
- Fail closed when a cross-currency post has no usable rate.
- Preserve original amount and currency on the user-facing transaction.
- Never log payees, notes, balances, or full posting payloads.
- Imports, budgets, and reports stay unavailable after the ledger ships.

## Testing Strategy

- Unit: balanced same-currency journal, unbalanced journal rejection, integer-only postings, split totals, transfer is not income or expense, card payment is a transfer, opening balance posts to equity, reversal restores the previous balance, missing FX rate fails closed, cross-currency journal uses clearing and exchange difference, domain package import boundary
- API/integration: unauthenticated ledger requests return 401; signed-in without TOTP returns 403; account create/list; transaction post; another user cannot read these rows; posted journal cannot be edited in place; export includes ledger records; deletion removes them
- Component: empty books, account create, transaction form, transfer form, missing-rate error, reconciliation mismatch, signed-in shell still shows no fake figures before the user enters them
- E2E: enrolled user creates an LKR cash account, posts an expense, sees the derived balance, records a USD account using a stored rate, reconciles the cash account; keyboard can complete transaction entry; imports, budgets, and reports remain unavailable
- Accessibility: axe or equivalent on ledger screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist accounts, a posted journal, and a derived balance against PostgreSQL
- Atomicity: a failed posting leaves no partial journal on PostgreSQL

Do not claim a check passed unless it was run. Test fixtures are not real household books.

## Boundaries

- Always: keep money in integer minor units; keep posted journals immutable; post atomically; preserve original amount and currency; derive balances from posted postings; require an enrolled TOTP session for ledger endpoints; filter ledger rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a live rate provider; changing the debit/credit balancing model after posted journals exist; storing attachments; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`
- Never: use floating-point currency arithmetic; overwrite original amounts with converted amounts; invent a rate; post a transfer as income or expense; invent a reconciling entry to force a match; silently delete posted history; implement statement import, budgets, tags, reports, households, or API keys in this module; show fake financial data; mix sample books into a real workspace; treat UI hiding as access control

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create bank, cash, and credit-card accounts, each with a catalogue currency, and list those accounts with balances derived from posted postings.
3. An enrolled user can create income and expense categories, including a subcategory, and post a transaction to a category. Uncategorised posts use the system uncategorised accounts.
4. An enrolled user can post income, expense, split, transfer, credit-card payment, opening-balance, and refund or reversal entries. Transfers and card payments do not change income or expense totals. Split lines sum to the original amount.
5. Posted journals are balanced and immutable. A correction creates a reversing or compensating journal. Account balances after reversal match the pre-error books plus the documented correction.
6. Same-currency posting uses integer arithmetic. Cross-currency posting stores the FX snapshot and balances through clearing and exchange-difference accounts. A missing rate fails closed. A test fails if posting stores or computes through a floating-point amount or rate.
7. Changing primary currency still stores a preference only. Posted original amounts, currencies, and snapshots stay unchanged.
8. An enrolled user can start a reconciliation session with a statement date and statement balance, mark transactions cleared, and finish only when the cleared total matches. A mismatch stays visible. The app does not invent a balancing transaction.
9. Unauthenticated ledger requests fail closed. A password-only or otherwise unverified session cannot read or write ledger records. One user cannot read another user's books.
10. Account export includes that user's accounts, categories, journals, postings, transactions, reconciliation sessions, and audit events. Password-confirmed deletion removes those ledger records.
11. The signed-in shell can open ledger account, transaction, and reconciliation surfaces. Imports, budgets, and reports remain unavailable. Empty books show an honest empty state. No fake balances, transactions, or charts appear.
12. Unposted transaction drafts can be saved locally and posted later. Drafts do not change posted balances.
13. Ledger migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun. A failed PostgreSQL posting leaves no partial journal.
14. Security model, privacy draft, feature checklist, README, and CHANGELOG describe the ledger, owner-scoped books, and the remaining unavailable modules. B4 and B5 can be marked present only after these criteria pass. A5 stays incomplete while rates remain manual-only.
15. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record meaningful financial changes without writing payees, notes, or balances into routine logs.

## Out of Scope (Deferred)

- Statement-file import, mapping, dedupe, reversible batches, CSV/JSON interchange export, and migration — `import-export`
- Envelope budgets, category budget amounts, rollover, tags, watchlists, safe-to-spend — `budgeting`
- Recurring bills, forecasts, savings goals, loans — `planning`
- Investment lots, prices, and CSE data — `investments`
- Business invoices and mileage — `business`
- Rules, merchant normalisation, health score, assistant — `intelligence`
- Charts and downloadable reports — `reporting`
- Household workspaces, invites, and shared books — `household`
- Versioned public REST API keys and webhooks — `developer-platform`
- Binary attachments
- Automatic CBSL or other provider ingestion
- Production Cloudflare deploy
- Treating A5 as fully complete while rates remain manual-only
- Conflict-free offline sync across devices or household members

## Open Questions

None blocking if the assumptions above are accepted. The items most likely to need a correction are per-user rather than workspace ownership until `household`, putting posting categories in `ledger` while budget amounts stay in `budgeting`, keeping tags out of this module, requiring a starter set of system accounts instead of sample books, and bounding offline work to local unposted drafts.
