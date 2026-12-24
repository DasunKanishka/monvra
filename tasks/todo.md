# Tasks: business — V1

Source spec: `spec/SPEC-business.md`  
Plan: `tasks/plan.md`

## Task 1: Total invoice lines and match a cash-basis payment

**Description:** Put host-independent invoice totals and cash-basis payment matching in the domain package. An invoice total is the sum of integer line amounts. Payment matches only a posted, non-reversed income row with the same amount and currency.

**Acceptance criteria:**

- [x] An invoice total equals the sum of integer line amounts, and an empty invoice or a non-integer amount fails closed
- [x] Payment matches only a posted income row with the same amount and currency
- [x] A reversed, expense, transfer, or mismatched row does not match

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no floating-point invoice arithmetic

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/invoice.ts`
- `packages/domain/src/invoice.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 2: Store mileage as metres and estimate with an integer rate

**Description:** Parse a kilometre string into integer metres and compute a mileage estimate from integer metres and an integer minor-unit rate per kilometre. The estimate writes no journal.

**Acceptance criteria:**

- [x] A decimal kilometre string parses to integer metres, and a value that cannot be represented at that scale fails closed
- [x] A mileage estimate uses integer metres and an integer rate per kilometre
- [x] `packages/domain` still has no host imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no floating-point distance or rate persistence helpers

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/mileage.ts`
- `packages/domain/src/mileage.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Derive business P&L from posted linked-account activity

**Description:** Sum posted income and expense on a business's linked accounts for a date range. Omit unlinked personal accounts. Treat transfers as transfers. Convert a foreign posted amount only with the journal FX snapshot.

**Acceptance criteria:**

- [x] P&L includes posted income and expense on linked accounts and omits unlinked personal accounts
- [x] Transfers are not income or expense
- [x] A missing FX snapshot leaves that foreign amount unconverted

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: P&L does not invent a rate or treat unpaid invoices as income

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/business-pnl.ts`
- `packages/domain/src/business-pnl.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 4: Estimate tax only from a sourced rate table

**Description:** Compute a labelled tax estimate from posted business profit, stored personal relief, and progressive bands as integer minor units and basis points. Return unavailable when no sourced table exists for the requested year.

**Acceptance criteria:**

- [x] A tax estimate uses stored relief and integer-basis-point bands
- [x] The estimate is unavailable when no sourced table exists for the requested year
- [x] The domain does not hardcode 2025/2026 IRD rates

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: no live tax-rate fetch

**Dependencies:** Task 3

**Files likely touched:**

- `packages/domain/src/tax-estimate.ts`
- `packages/domain/src/tax-estimate.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 5: Add business migrations for PostgreSQL and D1

**Description:** Add explicit `0011_business` migrations for businesses, account links, clients, invoices, invoice lines, mileage records, and tax-rate tables. Create no sample clients or invoices.

**Acceptance criteria:**

- [x] PostgreSQL and D1 SQL create owner-scoped business tables with integer minor units and integer metres
- [x] Business, client, invoice, mileage, and tax-table rows belong to a user id
- [x] Existing migrate tests still forbid sample inserts, and pre-business SQL still creates no business tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: Docker PostgreSQL applies `0011_business`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0011_business.postgres.sql`
- `packages/infra-db/migrations/0011_business.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Invoice totals, payment matching, mileage, P&L, and tax use integer units
- [x] Creating an invoice or mileage record implies no journal
- [x] Business migrations insert no sample clients or invoices
- [x] Review with human before HTTP and UI work

## Task 6: Add gated business profile and account-link routes

**Description:** Let an enrolled user create a business and link existing cash or bank accounts. Linking writes no journal and does not change derived balances. An account may be linked to only one business.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a session without verified TOTP returns 403
- [x] An enrolled user can create a business and link an existing LKR cash or bank account
- [x] Another user cannot read the business rows; linking an account writes no sample invoices and does not change that account's derived balance

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: unauthenticated business create returns 401 rather than 404

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/business.ts`
- `apps/api/src/app.business.test.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/log.ts`

**Estimated scope:** Medium: 3-5 files

## Task 7: Add gated client and invoice routes that write no journal

**Description:** Let an enrolled user create a client and a draft invoice, send it, or void it. These writes create no journal and do not change derived balances.

**Acceptance criteria:**

- [x] An enrolled user can create a client and a draft invoice whose total equals the sum of integer line amounts
- [x] Sending or voiding an invoice writes no journal and leaves the linked account balance unchanged
- [x] Another user cannot read the client or invoice rows

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: creating an invoice does not post income

**Dependencies:** Task 1, Task 6

**Files likely touched:**

- `apps/api/src/business.ts`
- `apps/api/src/app.business.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Link invoice payments and mileage reimbursements

**Description:** Let an enrolled user record mileage and link a matching posted income row to pay an invoice or reimburse mileage. Linking writes no second journal. A reversed linked row returns a paid invoice to sent.

**Acceptance criteria:**

- [x] Linking a matching posted income row marks the invoice paid and does not change the balance by itself
- [x] A mismatched, unlinked-account, or reversed row fails closed and leaves the invoice unpaid
- [x] Recording mileage writes no journal; linking a posted reimbursement does not change the balance by itself

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a failed payment link leaves the invoice unpaid

**Dependencies:** Task 1, Task 2, Task 7

**Files likely touched:**

- `apps/api/src/business.ts`
- `apps/api/src/app.business.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 9: Read P&L, cash figures, and tax estimates

**Description:** Return owner-scoped numeric P&L, business cash figures, unpaid invoice totals, and a labelled tax estimate. Keep unpaid invoices and P&L out of posted cash, safe-to-spend, and cash-flow.

**Acceptance criteria:**

- [x] P&L sums posted income and expense on linked accounts and omits unlinked personal accounts
- [x] Unpaid invoice totals stay distinct from posted cash; safe-to-spend and cash-flow still ignore unpaid invoices
- [x] Tax is labelled as an estimate and is unavailable without a sourced table for the requested year; a missing FX snapshot leaves a foreign amount unconverted

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: another user cannot read P&L or tax figures

**Dependencies:** Task 3, Task 4, Task 8

**Files likely touched:**

- `apps/api/src/business.ts`
- `apps/api/src/app.business.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Include business records in export and deletion

**Description:** Include businesses, account links, clients, invoices, invoice lines, mileage records, and tax-rate tables in account export, remove them on password-confirmed deletion, and audit business, client, invoice, mileage, and tax-table changes.

**Acceptance criteria:**

- [x] Account export includes that user's business records and no other user's rows
- [x] Password-confirmed deletion removes those business records
- [x] Business, client, invoice, mileage, and tax-table changes write audit events without business names, client names, invoice notes, mileage purposes, balances, or notes in routine logs

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: deletion of one user leaves another user's business rows

**Dependencies:** Task 8, Task 9

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/business.ts`
- `apps/api/src/app.business.test.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Records and derived figures

- [x] Sending an invoice leaves derived balances unchanged
- [x] A matching posted income link marks the invoice paid without a second journal
- [x] P&L reads owner-scoped posted activity on linked accounts

## Task 11: Add the signed-in business surface for profiles, accounts, clients, and invoices

**Description:** Open Business in the signed-in shell. Let the user create a business, link an account, create a client, and create an invoice. Empty books stay empty. Reports remain unavailable.

**Acceptance criteria:**

- [x] An enrolled user can open Business, create a business, link an LKR cash or bank account, and create a client and invoice
- [x] Creating or sending an invoice shows the linked account balance unchanged
- [x] Reports remain unavailable; empty books show no fake clients or sample invoices

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: signed-in empty books show no invented business figures

**Dependencies:** Task 6, Task 7

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/components/business/business-panel.tsx`
- `apps/web/src/components/business/business-panel.test.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 12: Add payment, mileage, P&L, and tax surfaces

**Description:** Let the signed-in user link a matching posted income row, record mileage, read numeric P&L, and see a tax estimate or an honest unavailable state.

**Acceptance criteria:**

- [x] An enrolled user can link a matching posted income row and see the invoice paid
- [x] Mileage can be recorded; P&L shows posted linked-account activity distinct from posted cash
- [x] Tax is labelled as an estimate and stays unavailable without a sourced table; reports remain unavailable

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: reports remain unavailable

**Dependencies:** Task 8, Task 9, Task 11

**Files likely touched:**

- `apps/web/src/components/business/business-panel.tsx`
- `apps/web/src/components/business/business-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Surfaces

- [x] Empty books show an honest empty business state
- [x] Reports remain unavailable
- [x] Unpaid invoices do not appear as posted cash

## Task 13: Add business e2e coverage and keep reports unavailable

**Description:** Cover the enrolled business path in Playwright: use an LKR cash or bank account, create a business, client, and invoice, confirm the account balance is unchanged, post matching income, link it, and see the invoice paid because of that posting.

**Acceptance criteria:**

- [x] Enrolled user creates a business, client, and invoice and sees the linked account balance unchanged
- [x] Posting matching income and linking it marks the invoice paid
- [x] Keyboard can create an invoice; reports remain unavailable
- [x] axe or equivalent runs on the business screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Business

**Dependencies:** Task 11, Task 12

**Files likely touched:**

- `apps/web/e2e/business.spec.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Small: 1-2 files

## Task 14: Update business docs, security model, privacy draft, and checklist

**Description:** Document dedicated linked accounts, cash-basis invoices, mileage logs, numeric P&L, and remaining unavailable reports. Mark D4 present only after the criteria pass, and keep tax estimates CONDITIONAL on sourced rates.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe business behaviour and the remaining unavailable reports module
- [x] Feature checklist records D4 as business and notes that tax estimates stay CONDITIONAL on sourced rates
- [x] Docs do not claim charts, invoice email, automated filing, production deploy, or sample clients

**Verification:**

- [x] Manual check: docs do not claim reports, automated filing, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 10, Task 13

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 15: Review business against the spec

**Description:** Run the business success criteria and fix gaps without expanding into accounts-receivable posting, invoice email, charts, reports, automated filing, sample clients, or paid services.

**Acceptance criteria:**

- [x] Spec success criteria 1–15 pass
- [x] No accounts-receivable posting, invoice email, chart, report, household, sample client, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose business path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 14

**Files likely touched:**

- Business files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
