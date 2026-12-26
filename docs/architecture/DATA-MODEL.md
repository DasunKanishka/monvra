# Data Model

Status: designed  
Module: `research`  
Spec: `spec/SPEC-research.md`  
Sources: `docs/research/FEATURE-FEASIBILITY.md`, `docs/research/SRI-LANKA-FINANCIAL-ECOSYSTEM.md`, `docs/research/FREE-INFRASTRUCTURE.md`  
Retrieved basis: 2026-12-22

## Purpose

Authoritative financial and application data model for Monvra. The database is not designed around UI screens. Budget envelopes, category budgets, safe-to-spend, forecasts, reports, and later bank aggregation or asset tracking all derive from this model.

This is a design document, not a migration.

## Money and time rules

1. Store money as integer minor units plus an ISO 4217 currency code. Never use floating-point currency arithmetic.
2. Respect ISO currency decimal conventions. LKR, USD, EUR, GBP, and AUD use 2 decimal places. Zero-decimal and three-decimal currencies must be representable even if unused in the Sri Lanka pilot.
3. Preserve the original transaction amount and currency. A converted reporting amount is a derived value, never a replacement.
4. Every conversion stores rate, rate source, and effective date. Indicative CBSL rates are not a user's bank transaction rate.
5. Persist timestamps in UTC. Render dates in the user's timezone. Sri Lanka default is Asia/Colombo.
6. Separate account balances from budget allocations.
7. Separate posted actuals from projections and scheduled items.
8. Transfers are not income or expense.
9. Excluded-from-budget and excluded-from-report flags are honoured by the calculations that claim to honour them.
10. Posted journal entries are immutable. Corrections use reversing or compensating entries.
11. Posting is atomic. A journal either fully commits or does not commit.
12. Soft-delete or reverse financial records. Do not silently destroy history.

## Ledger model

Monvra uses genuine double-entry bookkeeping.

### Core posting entities

| Entity                 | Role                                                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ledger_account`       | Chart-of-accounts node: asset, liability, equity, income, or expense. A user bank account, cash tin, or credit card is backed by a ledger account. Categories post to income or expense ledger accounts. |
| `journal_entry`        | Atomic accounting event with date, status, source, and memo. Status is draft, posted, or reversed.                                                                                                       |
| `posting`              | One debit or credit line on a journal entry, in integer minor units, with currency.                                                                                                                      |
| `commodity` / currency | ISO currency metadata, including minor-unit exponent.                                                                                                                                                    |

Invariant: for a posted journal, the sum of debits equals the sum of credits in the journal's balancing model. Same-currency journals balance in that currency. Cross-currency journals balance through documented FX clearing and exchange-difference accounts, not by dropping a remainder.

### User-facing transaction vs journal

A user-facing `transaction` is an application record: payee, notes, tags, import origin, split lines, attachments, and flags. It is not a substitute for the ledger.

- Creating, editing, importing, or reversing a transaction writes or reverses journal entries.
- A split transaction has split lines that sum to the original amount in the original currency.
- A transfer between two of the user's accounts is one journal, or a linked pair, that moves value between asset or liability accounts. It does not post to income or expense.
- A credit-card payment is a transfer from a cash/bank asset to the card liability, not an expense. The original card spend is the expense.
- Opening balances post against an equity opening-balance account.
- Reconciliation matches statement lines to posted transactions and records a reconciliation session. It does not invent unposted income to force a match.

### Multicurrency, FX clearing, and snapshots

For a transaction in account currency A, with user base currency B:

- Store original amount in A.
- If the posting account's currency is A, post in A.
- If a transfer moves value from an A account to a C account, post each side in its account currency and use an FX clearing account plus an exchange-difference income or expense account when the two sides, valued at the recorded rate, do not match in base currency.
- Store an `fx_rate_snapshot` on the journal or conversion: base currency, quote currency, rate as integer ratio or scaled integer, source (`manual`, `user_override`, or later `provider:<id>`), and effective date.
- Historical reports use the snapshot that was stored at posting or valuation time. They do not silently revalue history with today's rate unless the report is explicitly a current-valuation report.

V1 rate source default is manual entry, because CBSL redistribution rights are uncertain.

## Separation of concerns

| Concept                    | Stored as                                                      | Must not be confused with    |
| -------------------------- | -------------------------------------------------------------- | ---------------------------- |
| Account balance            | Sum of posted postings on the backing ledger account           | Envelope available amount    |
| Budget allocation          | `budget_allocation` rows for a period and envelope or category | Bank transaction             |
| Actual transaction         | Posted journal plus user-facing transaction                    | Forecast item                |
| Scheduled / projected item | `scheduled_transaction` or forecast assumption                 | Posted balance               |
| Investment lot             | `investment_transaction` and holding lots                      | General asset valuation      |
| Loan balance               | Loan principal and payment schedule                            | D1 property or vehicle asset |

Allocating money to an envelope creates no bank posting.

## Entity evaluation

Entities named in the product brief:

| Entity                  | V1  | Notes                                                                                    |
| ----------------------- | --- | ---------------------------------------------------------------------------------------- |
| Users                   | yes | Identity record. Credentials live in the auth subsystem, not in financial tables.        |
| Households              | yes | Shared workspace. A user may also have a private personal workspace.                     |
| Household memberships   | yes | Role: owner, administrator, editor, viewer. Permissions enforced server-side.            |
| Household invitations   | yes | Invitee, role, expiry, and acceptance state. Email delivery remains CONDITIONAL.         |
| Accounts                | yes | User financial accounts, each tied to a ledger account and a currency.                   |
| Account types           | yes | Bank, cash, credit card, and later investment or loan wrappers.                          |
| Currencies              | yes | ISO codes and minor units.                                                               |
| Transactions            | yes | User-facing records linked to journals.                                                  |
| Journal entries         | yes | Authoritative accounting events.                                                         |
| Ledger postings         | yes | Debit and credit lines.                                                                  |
| Categories              | yes | Groups and subcategories mapped to income/expense ledger accounts.                       |
| Budget periods          | yes | Monthly or custom.                                                                       |
| Budget allocations      | yes | Envelope or category assignments. Not bank movements.                                    |
| Envelopes               | yes | Zero-based budgeting containers. May map to categories.                                  |
| Tags                    | yes | Many-to-many with transactions.                                                          |
| Merchant records        | yes | Normalised payee, distinct from raw import description.                                  |
| Rules                   | yes | Conditions and actions with priority.                                                    |
| Scheduled transactions  | yes | Future actuals only after user confirmation or matching.                                 |
| Recurring bills         | yes | Recurrence, expected amount, due date, payment status.                                   |
| Savings goals           | yes | Target, date, contributions, allocation from available cash.                             |
| Loans                   | yes | Principal, rate, schedule. Distinct from FUTURE asset tracking.                          |
| Loan payments           | yes | Linked to journals when posted.                                                          |
| Exchange rates          | yes | History plus snapshots. Manual in V1.                                                    |
| Investment portfolios   | yes | Manual-first.                                                                            |
| Securities              | yes | User-defined instruments. Prices are manual or imported, with source and date.           |
| Investment transactions | yes | Buy, sell, dividend, fee.                                                                |
| Businesses              | yes | Multiple per user.                                                                       |
| Clients                 | yes | Business clients.                                                                        |
| Invoices                | yes | Status and payment tracking. Payment posts through the ledger.                           |
| Mileage records         | yes | Business mileage, not a bank transaction unless reimbursed.                              |
| Comments                | yes | Household transaction comments.                                                          |
| Notifications           | yes | In-app first. Email delivery is CONDITIONAL on a sending domain.                         |
| Import batches          | yes | File hash, parser, account, status, reversible.                                          |
| Audit events            | yes | Meaningful financial and permission changes. No secrets or full statement dumps in logs. |
| API keys                | yes | Hashed, scoped, revocable.                                                               |
| Webhooks                | yes | Endpoint, secret, event log, retry, HMAC.                                                |

Additional supporting records:

| Entity                  | V1                  | Notes                                                                           |
| ----------------------- | ------------------- | ------------------------------------------------------------------------------- |
| Watchlists              | yes                 | Saved filters over tags, merchants, or categories.                              |
| Attachments             | yes where practical | Stored in object storage or local filesystem; metadata in the database.         |
| Import row errors       | yes                 | Row-level messages.                                                             |
| Reconciliation sessions | yes                 | Statement vs books.                                                             |
| Tax rate tables         | yes                 | Year, effective date, source, jurisdiction. Not hardcoded without those fields. |
| Health score snapshots  | yes                 | Factor values and explanation, not a black box.                                 |
| Offline drafts          | yes                 | Local drafts only. Sync requires conflict handling.                             |
| Demo dataset marker     | yes                 | Demo records never mix into a real user's books.                                |

## FUTURE boundaries

These are not V1 tables that the UI pretends to fill. The ledger must still be able to accept them later without rewrite:

- Bank aggregation connections, consent records, and provider account mappings. Imported or aggregated lines still become ordinary transactions and journals.
- General assets, valuations, crypto wallets, and combined net-worth snapshots. They may later post valuation journals, but they do not replace C4 loans or D2 holdings.

## Production operations data

Both production runtimes use PostgreSQL. Migration `0020_backup_status` adds `backup_status`, a single row recording the latest backup attempt, its outcome, and the latest successful backup. Migration `0021_temporary_files` adds the private `temporary_files` table, which stores pending import or migration bytes with the user and workspace. Each file belongs to exactly one import batch or migration batch. Finishing a batch or deleting its user removes the file. Abandoned files expire after seven days.

Migration `0022_rate_limits` adds `operation_rate_limit`, with one request counter and window start per user for expensive operations. Migration `0023_account_deletion` removes verification records and invitations associated with a deleted user. Encrypted full-database backups include these tables. Restore removes sessions and verification records.

## Access control

- A user can read or write only records in workspaces they belong to, according to role.
- Household deletion of a member must not delete another member's private records.
- API keys inherit scoped permissions and cannot exceed the owning user's rights.
- Queries always filter by workspace and membership. UI hiding is not access control.

## Integrity constraints

- Foreign keys from postings to journals and ledger accounts.
- Unique import fingerprint per account to make re-import idempotent.
- Check constraints: minor units are integers; currency codes are present; posted journals have at least two postings.
- Indexes for account, date, payee, category, tag, import batch, and workspace.
- Journal posting uses ordinary SQL transactions in PostgreSQL on both Docker and Cloudflare Workers.

## What this model refuses

- Floating-point money
- A single `transactions` table used as the only books
- Transfers posted as income or expense
- Budget allocations that change bank balances
- Converted amounts that overwrite original currency amounts
- Forecast rows mixed into posted balances
- Sample data in a real user's workspace
