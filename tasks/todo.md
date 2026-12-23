# Tasks: ledger — V1

Source spec: `spec/SPEC-ledger.md`  
Plan: `tasks/plan.md`

## Task 1: Add same-currency journal balancing and integer postings

**Description:** Put host-independent journal rules in the domain package: positive integer postings, debit and credit directions, and a same-currency balance check that rejects unbalanced or empty journals.

**Acceptance criteria:**

- [x] A same-currency journal with equal debit and credit minor units is accepted
- [x] An unbalanced journal, a one-line journal, and a zero or negative posting are rejected
- [x] Posting amounts stay integers; a non-integer amount is rejected

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: `packages/domain` still has no host imports

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/journal.ts`
- `packages/domain/src/journal.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Add transfer, split, card-payment, opening-balance, and reversal builders

**Description:** Build the domain journals for everyday books: income and expense, splits that sum to the original amount, transfers, credit-card payments, opening balances, and reversals that restore the previous effect.

**Acceptance criteria:**

- [x] A transfer or credit-card payment moves value between asset or liability accounts and does not post income or expense
- [x] Split lines that do not sum to the original amount are rejected
- [x] An opening balance posts against opening-balance equity; a reversal negates the original posted effect

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: transfer builder never creates an income or expense line

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/posting.ts`
- `packages/domain/src/posting.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 3: Add cross-currency posting through FX clearing

**Description:** Post a journal whose sides use different currencies by citing an FX snapshot, routing through FX clearing, and recording an exchange difference when the two sides do not match in the balancing currency.

**Acceptance criteria:**

- [x] A cross-currency transfer stores the integer rate ratio, source, and effective date
- [x] The journal balances through FX clearing and exchange-difference accounts
- [x] A missing rate fails closed and does not invent 1:1

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: original amounts and currencies stay on the posting result

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/cross-currency.ts`
- `packages/domain/src/cross-currency.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 4: Add ledger migrations for PostgreSQL and D1

**Description:** Add explicit `0005_ledger` migrations for accounts, categories, journals, postings, transactions, reconciliation sessions, and audit events. Create no sample books.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create the ledger tables with owner foreign keys and `ON DELETE CASCADE` from `"user"`
- [x] Check constraints keep minor units integral and require currency codes
- [x] Existing migrate tests stop forbidding ledger tables only after `0005_ledger` exists, and still forbid sample inserts

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0005_ledger`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0005_ledger.postgres.sql`
- `packages/infra-db/migrations/0005_ledger.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Unbalanced journals fail; transfers are not income or expense
- [x] Cross-currency posting fails closed without a rate
- [x] Ledger migrations apply on PostgreSQL and insert no sample books
- [x] Review with human before HTTP and UI work

## Task 5: Add gated accounts and categories API

**Description:** Let an enrolled user create and list financial accounts and posting categories. Create system ledger accounts on first use. Derive balances from posted postings.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can create bank, cash, and credit-card accounts and income or expense categories, including a subcategory
- [x] One user cannot read another user’s accounts or categories; new accounts start at a zero derived balance

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated `GET /api/ledger/accounts` returns 401

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Add accounts and categories UI in the signed-in shell

**Description:** Replace the unavailable accounts state with real account and category surfaces. Empty books stay empty. Imports, budgets, and reports remain unavailable.

**Acceptance criteria:**

- [x] An enrolled user can create and list accounts and categories from the signed-in shell
- [x] Empty books show an honest empty state and no fake balances
- [x] Imports, budgets, and reports remain unavailable

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: signed-in empty books show no invented figures

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/ledger/account-list.tsx`
- `apps/web/src/components/ledger/account-list.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Accounts

- [x] Unauthenticated and password-only sessions cannot read or write accounts
- [x] An enrolled user can create a bank, cash, or card account and a category
- [x] Empty books show no fake balances; imports, budgets, and reports stay unavailable

## Task 7: Add same-currency income and expense posting API

**Description:** Post a same-currency income or expense transaction as one atomic balanced journal, keep the original amount, and return the derived account balance.

**Acceptance criteria:**

- [x] An enrolled user can post income and expense against an account in that account’s currency
- [x] The posted journal is balanced, the original amount is stored, and the derived balance changes by that amount
- [x] A failed post leaves no partial journal; uncategorised posts use the system uncategorised accounts

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: PostgreSQL rollback leaves no orphan postings after a forced failure

**Dependencies:** Task 2, Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Add transfers, splits, card payments, opening balances, and reversals API

**Description:** Extend posting so an enrolled user can transfer, split, pay a credit card, set an opening balance, and reverse a posted transaction without rewriting history.

**Acceptance criteria:**

- [x] Transfers and card payments do not change income or expense totals
- [x] Split lines must sum to the original amount; opening balances post against equity
- [x] Reversing a posted transaction writes a new journal and restores the derived balance; the original posted journal stays immutable

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: an in-place edit of a posted journal is rejected

**Dependencies:** Task 7

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Add transaction UI that shows derived balances

**Description:** Add signed-in transaction entry and history for income, expense, transfer, split, card payment, opening balance, and reversal. Balances come from the API.

**Acceptance criteria:**

- [x] An enrolled user can post those transaction kinds and see the derived account balance
- [x] The form keeps the original amount and currency visible
- [x] Keyboard can complete a same-currency expense entry

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: empty history stays empty until the user posts

**Dependencies:** Task 6, Task 8

**Files likely touched:**

- `apps/web/src/components/ledger/transaction-form.tsx`
- `apps/web/src/components/ledger/transaction-form.test.tsx`
- `apps/web/src/components/ledger/transaction-list.tsx`
- `apps/web/src/app/app.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 10: Add cross-currency posting with stored FX snapshots

**Description:** Allow a transaction or transfer whose account currency differs from the other side, using a stored FX rate or a one-off override, and persist the snapshot on the journal.

**Acceptance criteria:**

- [x] Cross-currency posting stores original amounts plus the integer rate, source, and effective date
- [x] A missing rate fails closed
- [x] Changing primary currency does not rewrite posted amounts or snapshots

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] `pnpm --filter @monvra/web test`

**Dependencies:** Task 3, Task 9

**Files likely touched:**

- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`
- `apps/web/src/components/ledger/transaction-form.tsx`
- `apps/web/src/components/ledger/transaction-form.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Posting

- [x] Posted journals stay balanced and immutable
- [x] Reversal restores the previous derived balance plus the documented correction
- [x] A missing FX rate fails closed; original amounts stay on the transaction

## Task 11: Add reconciliation sessions

**Description:** Let an enrolled user reconcile an account against a statement date and statement balance by marking posted transactions cleared. A mismatch cannot be closed by inventing a transaction.

**Acceptance criteria:**

- [x] An enrolled user can start a reconciliation session and mark transactions cleared
- [x] The session finishes only when the cleared total matches the statement balance
- [x] A mismatch stays visible and creates no balancing transaction

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] `pnpm --filter @monvra/web test`

**Dependencies:** Task 8, Task 9

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`
- `apps/web/src/components/ledger/reconciliation.tsx`
- `apps/web/src/components/ledger/reconciliation.test.tsx`

**Estimated scope:** Medium: 5 files

## Task 12: Record audit events and include ledger records in export and deletion

**Description:** Write audit events for meaningful ledger changes, include the owner’s books in account export, and remove those rows on password-confirmed deletion.

**Acceptance criteria:**

- [x] Posting, reversal, account create, and reconciliation finish write audit events without putting payees or balances into routine logs
- [x] Account export includes accounts, categories, journals, postings, transactions, reconciliation sessions, and audit events
- [x] Password-confirmed deletion removes those ledger records

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] `pnpm --filter @monvra/web test`

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`
- `apps/web/src/components/auth/account-data.tsx`
- `apps/web/src/components/auth/account-data.test.tsx`
- `packages/infra-db/migrations/0006_ledger_delete.postgres.sql`
- `packages/infra-db/migrations/0006_ledger_delete.d1.sql`

**Estimated scope:** Medium: 3-5 files

## Task 13: Save local unposted transaction drafts

**Description:** Let the signed-in UI save an unposted transaction draft on the device and post it later. Drafts never change posted balances.

**Acceptance criteria:**

- [x] An unposted draft can be saved and restored locally
- [x] Posting a draft creates a real journal and removes or marks the draft posted
- [x] A draft does not change derived account balances

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: refresh keeps an unposted draft and does not change the posted balance

**Dependencies:** Task 9

**Files likely touched:**

- `apps/web/src/components/ledger/transaction-form.tsx`
- `apps/web/src/components/ledger/transaction-form.test.tsx`
- `apps/web/src/lib/ledger-drafts.ts`
- `apps/web/src/lib/ledger-drafts.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Records

- [ ] Reconciliation mismatch stays visible and invents no transaction
- [ ] Export and deletion cover the owner’s books
- [ ] Drafts do not change posted balances

## Task 14: Add ledger e2e coverage and keep later modules unavailable

**Description:** Cover the enrolled ledger path in Playwright: create an account, post an expense, see the derived balance, and confirm imports, budgets, and reports stay unavailable.

**Acceptance criteria:**

- [ ] Enrolled user creates an LKR cash account, posts an expense, and sees the derived balance
- [ ] Keyboard can complete expense entry
- [ ] Imports, budgets, and reports remain unavailable and no fake figures appear
- [ ] axe or equivalent runs on the ledger screens

**Verification:**

- [ ] `pnpm test:e2e`
- [ ] Manual check: mobile viewport still reaches accounts and transactions

**Dependencies:** Task 10, Task 11, Task 12, Task 13

**Files likely touched:**

- `apps/web/e2e/ledger.spec.ts`
- `apps/web/e2e/shell.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 15: Update ledger docs, security model, privacy draft, and checklist

**Description:** Document owner-scoped books, derived balances, reconciliation, and remaining unavailable modules. Mark B4 and B5 present only as ledger behaviour, without claiming imports or budgets.

**Acceptance criteria:**

- [ ] README, CHANGELOG, security model, and privacy draft describe ledger behaviour
- [ ] Feature checklist records B4 and B5 as ledger without claiming import, budget, or automatic FX feeds
- [ ] Docs do not claim production deploy or sample books

**Verification:**

- [ ] Manual check: docs do not claim imports, budgets, or production deploy
- [ ] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 12, Task 14

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 16: Review ledger against the spec

**Description:** Run the ledger success criteria and fix gaps without expanding into imports, budgets, tags, or a live rate provider.

**Acceptance criteria:**

- [ ] Spec success criteria 1–15 pass
- [ ] No import, budget, tag, household, sample books, or paid FX feed were added
- [ ] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [ ] `pnpm test:e2e`
- [ ] Docker Compose account and posting path
- [ ] Manual check: `resources/` remains gitignored

**Dependencies:** Task 15

**Files likely touched:**

- Ledger files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [ ] All acceptance criteria met
- [ ] Spec success criteria met
- [ ] Ready for review
