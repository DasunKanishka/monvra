# Tasks: fx — V1

Source spec: `spec/SPEC-fx.md`  
Plan: `tasks/plan.md`

## Task 1: Add the currency catalogue and cited minor-unit exponents

**Description:** Put ISO 4217 currency metadata in the host-independent domain package, including 0-decimal and 3-decimal exponents, and record the dated source of those exponents.

**Acceptance criteria:**

- [x] Catalogue lookup returns code, English name, and minor-unit exponent for LKR, USD, JPY, and a 3-decimal currency
- [x] Unknown or malformed codes are rejected
- [x] The exponent source and retrieval date are recorded in code or a nearby domain note

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: exponents match the cited ISO 4217 or CLDR source
- [x] Manual check: `packages/domain` still has no host imports

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/currency.ts`
- `packages/domain/src/currency.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/boundary.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Add integer rate ratios, inverse lookup, and dated rate selection

**Description:** Parse a decimal rate string into a reduced positive integer ratio, invert a pair, and select the latest usable rate on or before a date without using floats.

**Acceptance criteria:**

- [x] `1 USD = 305.25 LKR` becomes a positive integer ratio and round-trips without a stored float
- [x] Inverse lookup swaps an existing opposite pair; a missing pair fails closed
- [x] Lookup uses the latest recorded rate on or before the requested date and does not invent today’s rate

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: zero, negative, and non-decimal rates are rejected

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/rate.ts`
- `packages/domain/src/rate.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 3: Add integer conversion and immutable snapshot values

**Description:** Convert integer minor-unit money with a stored ratio, round half away from zero, preserve the original amount, and return snapshot fields the API can persist.

**Acceptance criteria:**

- [x] Conversion uses integer arithmetic and target-currency exponents, including JPY and a 3-decimal currency
- [x] Same-currency conversion is identity and needs no stored rate
- [x] The original money value is unchanged; a missing rate fails closed
- [x] Snapshot values include converted money, ratio, source, and effective date

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: conversion does not compute the stored rate through IEEE-754 division

**Dependencies:** Task 2

**Files likely touched:**

- `packages/domain/src/convert.ts`
- `packages/domain/src/convert.test.ts`
- `packages/domain/src/index.ts`
- `packages/domain/src/money.ts`

**Estimated scope:** Medium: 3-5 files

## Task 4: Add FX migrations for PostgreSQL and D1

**Description:** Create catalogue, rate-history, and conversion-snapshot tables with owner foreign keys, seed the catalogue, and keep ledger tables out of this module.

**Acceptance criteria:**

- [x] PostgreSQL and D1 migrations create `currency`, `fx_rate`, and `fx_conversion_snapshot` (or equivalent names with the same meaning)
- [x] Catalogue seed includes the domain currencies and no sample user rates
- [x] FX rows reference `"user"` with `ON DELETE CASCADE`
- [x] Migration SQL contains no journal, posting, or ledger-account tables

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: migration SQL contains no ledger posting tables

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/migrations/0004_fx.postgres.sql`
- `packages/infra-db/migrations/0004_fx.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`
- `packages/infra-db/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Domain and schema

- [x] Catalogue includes 0-decimal and 3-decimal currencies
- [x] Conversion tests use integer ratios and fail on missing rates
- [x] FX migrations apply on PostgreSQL and create no ledger tables
- [x] Review with human before HTTP and UI work

## Task 5: Add gated rate-history API

**Description:** Let an enrolled user append and list their own manual rates. Reject anonymous, unverified, and cross-user access.

**Acceptance criteria:**

- [ ] `POST` and `GET` rate routes require an enrolled TOTP session
- [ ] A correction inserts a new history row and does not rewrite earlier rows
- [ ] One user cannot read another user’s rates
- [ ] Unauthenticated requests return 401; signed-in without TOTP returns 403

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: FX logs do not contain amounts as routine payloads if that would violate the security model

**Dependencies:** Task 2, Task 4

**Files likely touched:**

- `apps/api/src/fx.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.fx.test.ts`
- `apps/api/src/errors.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Add rate-book UI in the signed-in shell

**Description:** Show an empty rate book, let the enrolled user add a manual rate, and list history. Keep later modules unavailable.

**Acceptance criteria:**

- [ ] The signed-in shell can open the rate book
- [ ] Empty state does not invent rates
- [ ] A saved manual rate appears with pair, ratio or entered decimal, source, and effective date
- [ ] Ledger, imports, budgets, and reports remain unavailable

**Verification:**

- [ ] `pnpm --filter @monvra/web test`
- [ ] Manual check: keyboard can reach the rate form

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/components/fx/rate-book.tsx`
- `apps/web/src/components/fx/rate-book.test.tsx`
- `apps/web/src/app/app.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Rate book

- [ ] Unauthenticated and password-only sessions cannot read or write rates
- [ ] An enrolled user can add a manual rate and see append-only history
- [ ] Signed-in shell still has no fake figures; ledger stays unavailable

## Task 7: Add conversion and snapshot API

**Description:** Convert an amount with a stored manual rate or a one-off user override, persist an immutable snapshot, and fail closed when no usable rate exists.

**Acceptance criteria:**

- [ ] Conversion returns original money, converted money, integer ratio, source, and effective date
- [ ] Inverse lookup works when only the opposite pair exists
- [ ] A user override is stored as `user_override` and does not rewrite history unless the user also saves a manual rate
- [ ] Missing rates fail closed; another user cannot read the snapshot

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: same-currency conversion succeeds without a stored rate

**Dependencies:** Task 3, Task 5

**Files likely touched:**

- `apps/api/src/fx.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.fx.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 8: Add conversion UI

**Description:** Let the enrolled user convert an amount, see original and converted values with source and date, and see an honest error when no rate exists.

**Acceptance criteria:**

- [ ] Conversion form shows original and converted amounts plus source and effective date
- [ ] Missing-rate error does not invent a result
- [ ] User can convert with a stored rate or a one-off override
- [ ] No fake balances or charts appear

**Verification:**

- [ ] `pnpm --filter @monvra/web test`
- [ ] Manual check: keyboard can complete a conversion

**Dependencies:** Task 6, Task 7

**Files likely touched:**

- `apps/web/src/components/fx/convert-form.tsx`
- `apps/web/src/components/fx/convert-form.test.tsx`
- `apps/web/src/app/app.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 9: Restrict primary-currency preference to catalogue codes

**Description:** Keep primary currency as an identity preference, but accept only catalogue codes now that the catalogue exists. Changing it still does not convert stored snapshots.

**Acceptance criteria:**

- [ ] Preference updates reject a currency that is not in the catalogue
- [ ] `LKR` remains the default for new users
- [ ] Changing primary currency does not rewrite FX snapshots

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] `pnpm --filter @monvra/web test`

**Dependencies:** Task 1, Task 4

**Files likely touched:**

- `apps/api/src/preferences.ts`
- `apps/api/src/preferences.test.ts`
- `apps/api/src/app.ts`
- `apps/web/src/components/auth/preference-settings.tsx`
- `apps/web/src/components/auth/preference-settings.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 10: Include FX records in export and deletion

**Description:** Export the owner’s rates and snapshots with the identity payload, and ensure password-confirmed deletion removes those FX records.

**Acceptance criteria:**

- [ ] Account export includes that user’s FX rates and conversion snapshots
- [ ] Export still omits secrets
- [ ] Password-confirmed deletion removes the user’s FX rows
- [ ] Ledger deletion stays out of scope

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: deletion still requires the current password

**Dependencies:** Task 5, Task 7

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.fx.test.ts`
- `apps/api/src/app.auth.test.ts`
- `apps/web/src/components/auth/account-data.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Conversion

- [ ] Conversion keeps original amount, converted amount, ratio, source, and date
- [ ] Inverse lookup and user override both work
- [ ] Preference, export, and deletion honour the catalogue and owner’s FX records

## Task 11: Add FX e2e coverage and keep later modules unavailable

**Description:** Prove the enrolled dogfood path: record a USD/LKR rate, convert an amount, and keep ledger unavailable. Cover desktop and a mobile viewport.

**Acceptance criteria:**

- [ ] E2E records a rate and converts an amount after TOTP
- [ ] Keyboard can complete rate entry
- [ ] Ledger remains unavailable and no fake figures appear
- [ ] axe or equivalent runs on the FX screens

**Verification:**

- [ ] `pnpm test:e2e`
- [ ] Manual check: mobile viewport still reaches the rate book

**Dependencies:** Task 8, Task 9, Task 10

**Files likely touched:**

- `apps/web/e2e/shell.spec.ts`
- `apps/web/e2e/fx.spec.ts`
- `apps/web/playwright.config.ts`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 12: Update FX docs, security model, privacy draft, and checklist

**Description:** Document manual FX, owner-scoped rates, the missing automatic-rate feed, and the remaining unavailable modules. Do not mark A5 complete.

**Acceptance criteria:**

- [ ] README, CHANGELOG, security model, and privacy draft describe manual FX behaviour
- [ ] Feature checklist records manual catalogue, rates, and conversion without claiming automatic feeds
- [ ] Docs do not claim CBSL ingestion, ledger posting, or production deploy

**Verification:**

- [ ] Manual check: docs do not claim automatic FX or production deploy
- [ ] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 10, Task 11

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 13: Review FX against the spec

**Description:** Run the FX success criteria and fix gaps without expanding into the ledger or a live rate provider.

**Acceptance criteria:**

- [ ] Spec success criteria 1–15 pass
- [ ] No ledger, CBSL scrape, paid FX feed, household, or sample rates were added
- [ ] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [ ] `pnpm test:e2e`
- [ ] Docker Compose rate and conversion path
- [ ] Manual check: `resources/` remains gitignored

**Dependencies:** Task 12

**Files likely touched:**

- FX files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [ ] All acceptance criteria met
- [ ] Spec success criteria met
- [ ] Ready for review
