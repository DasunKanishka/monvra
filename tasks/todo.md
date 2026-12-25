# Tasks: reporting — V1

Source spec: `spec/SPEC-reporting.md`  
Plan: `tasks/plan.md`

## Task 1: Include eligible rows in income and expense reports

**Description:** Put host-independent income and expense inclusion in the domain package. Income, expense, and refunds can enter a report. Transfers, card payments, opening balances, reversed rows, and `excludedFromReport` rows stay out. Refunds reduce expense.

**Acceptance criteria:**

- [x] A transfer, card payment, opening balance, reversed row, or `excludedFromReport` row is omitted
- [x] An income or expense row is included, and a refund reduces expense
- [x] `packages/domain` still has no host imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: inclusion helpers write no journal

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/report-inclusion.ts`
- `packages/domain/src/report-inclusion.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 2: Filter posted rows and list uncategorised spend

**Description:** Apply an inclusive date range and optional account, category, and tag filters. Split lines count in their own categories. Uncategorised posted spend stays in a separate bucket.

**Acceptance criteria:**

- [x] A row outside the inclusive date range, account, category, or tag filter is omitted
- [x] Split lines count in their own categories
- [x] Uncategorised spend is listed separately and is not assigned a named category

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: filters use posted dates and integer minor units

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/report-filter.ts`
- `packages/domain/src/report-filter.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Bucket heatmap dates and compare equal-length ranges

**Description:** Build the default current-month range in the user's timezone, heatmap cells for every inclusive date in the selected range, and a prior range of equal length. Comparison stays in integer minor units.

**Acceptance criteria:**

- [x] The default range is the current calendar month in the user's timezone
- [x] Heatmap dates cover every inclusive day in the selected range, including zero-spend days
- [x] The prior range is the immediately preceding range of equal day length, and comparison uses integer minor units

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: default timezone fallback is `Asia/Colombo`

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/report-range.ts`
- `packages/domain/src/report-range.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 4: Convert reporting amounts fail-closed from the stored snapshot

**Description:** Convert a posted amount into the user's primary currency with the journal FX snapshot. Same-currency amounts stay as posted. A missing snapshot lists the amount as unconverted.

**Acceptance criteria:**

- [x] A same-currency amount stays in integer minor units of that currency
- [x] A foreign-currency amount with a stored snapshot converts with that snapshot
- [x] A missing snapshot lists the amount as unconverted and does not invent a rate

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: conversion helpers do not use today's rate for a historical report

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/report-fx.ts`
- `packages/domain/src/report-fx.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Domain

- [x] Inclusion, filters, heatmap dates, comparison, and conversion use integer units
- [x] A missing FX snapshot leaves that amount unconverted
- [x] Domain reporting stays free of host imports
- [x] Review with human before HTTP and UI work

## Task 5: Read filtered income, expense, category, heatmap, and comparison reports

**Description:** Add enrolled, owner-scoped reads for income, expense, net, spend by category, the daily expense heatmap, and the prior-range comparison. A report read writes no journal and changes no balance.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a signed-in session without TOTP returns 403
- [x] A filtered LKR income and expense report matches posted books and omits transfers, card payments, reversed rows, and `excludedFromReport` rows
- [x] Another user cannot read these figures, and a report read leaves balances unchanged

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: default filters use the current month in the user's timezone

**Dependencies:** Task 1, Task 2, Task 3, Task 4

**Files likely touched:**

- `apps/api/src/reporting.ts`
- `apps/api/src/app.reporting.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Read budget, cash, investment, and business report kinds

**Description:** Return budget allocated, spent, and remaining; posted cash and bank beside the planning projection; investment allocation and TWR or MWR from stored prices; and business P&L. Reuse the figures those modules already compute. A missing source figure leaves that report unavailable.

**Acceptance criteria:**

- [x] Budget, planning, investment, and business report kinds match the figures those modules already compute
- [x] Posted cash stays distinct from projected cash, investment market value, and business P&L
- [x] A missing period, projection input, stored price, or business leaves that report unavailable

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a report read writes no journal

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/reporting.ts`
- `apps/api/src/app.reporting.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 7: Download the current filtered report as CSV and JSON

**Description:** Let the enrolled owner download the current filtered report as CSV and JSON. Do not keep a generated file after the download completes. PDF and XLSX stay unclaimed.

**Acceptance criteria:**

- [x] CSV and JSON downloads contain the filtered figures for the current report
- [x] A download writes no journal and changes no derived balance
- [x] Another user cannot download these figures

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: downloads do not replace the existing posted-transaction CSV and JSON exports

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/reporting.ts`
- `apps/api/src/app.reporting.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 8: Fail closed unauthenticated reporting routes and redact report logs

**Description:** When auth is not configured, every reporting route stubs 401. Routine logs redact category names and report totals as well as the existing sensitive fields.

**Acceptance criteria:**

- [x] Unauthenticated reporting requests return 401 rather than 404
- [x] Log redaction covers category names and report totals
- [x] Routine logs do not contain payees, notes, balances, or report totals

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: reporting stubs match the intelligence fail-closed pattern

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Derived figures

- [x] A filtered LKR report matches posted books and leaves balances unchanged
- [x] Another user cannot read these figures
- [x] Budget, planning, investment, and business kinds reuse those modules' figures
- [x] Unauthenticated reporting requests return 401

## Task 9: Open Reports with filters, default month, and an honest empty state

**Description:** Open Reports in the signed-in shell. Let the user filter by date range, account, category, and tag. The default range is the current calendar month. Empty books stay empty. Household stays unavailable.

**Acceptance criteria:**

- [x] The signed-in shell can open Reports
- [x] The default range is the current calendar month, and the user can change date, account, category, and tag filters
- [x] Empty books show an honest empty reports state; household remains unavailable

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: no sample charts appear

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/app/shell.test.tsx`
- `apps/web/src/components/reporting/reports-panel.tsx`
- `apps/web/src/components/reporting/reports-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 10: Show the category chart, heatmap, and comparison with numeric tables

**Description:** Draw spend by category, the daily expense heatmap, and the prior-range comparison from the integer series already returned by the report. Each chart has a numeric table. Colour is not the only encoding.

**Acceptance criteria:**

- [x] The category chart, heatmap, and comparison use the same integer figures as their tables
- [x] Heatmap cells expose values as text
- [x] Keyboard can change the date range

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: no charting library was added

**Dependencies:** Task 5, Task 9

**Files likely touched:**

- `apps/web/src/components/reporting/reports-panel.tsx`
- `apps/web/src/components/reporting/reports-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Task 11: Show budget, cash, investment, and business reports and downloads

**Description:** Let the signed-in user read budget, planning, investment, and business report kinds, including an honest unavailable state, and download the current filtered report as CSV and JSON.

**Acceptance criteria:**

- [x] Budget, cash, investment, and business reports show the reused figures or an honest unavailable state
- [x] Posted cash stays labelled separately from projected cash
- [x] CSV and JSON download controls are present; PDF and XLSX are not claimed

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: household remains unavailable

**Dependencies:** Task 6, Task 7, Task 9

**Files likely touched:**

- `apps/web/src/components/reporting/reports-panel.tsx`
- `apps/web/src/components/reporting/reports-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Surfaces

- [x] Empty books show an honest empty reports state
- [x] Every chart has a numeric table
- [x] Household remains unavailable

## Task 12: Add reporting e2e coverage and keep household unopened

**Description:** Cover the enrolled reporting path in Playwright: post an LKR expense, open Reports, see the expense in the current-month total and category table, download CSV, and keep household unopened. Update existing e2e and shell assertions that currently expect Reports unavailable.

**Acceptance criteria:**

- [x] Enrolled user posts an LKR expense, opens Reports, and sees the expense in the current-month total and category table
- [x] The user can download CSV; keyboard can change the date range; household remains unopened
- [x] axe or equivalent runs on the reports screen

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Reports

**Dependencies:** Task 9, Task 10, Task 11

**Files likely touched:**

- `apps/web/e2e/reporting.spec.ts`
- `apps/web/src/app/shell.test.tsx`
- `apps/web/e2e/ledger.spec.ts`
- `apps/web/e2e/intelligence.spec.ts`
- Existing e2e specs that assert `Reports — unavailable`

**Estimated scope:** Medium: assertion updates plus reporting e2e

## Task 13: Update reporting docs, security model, privacy draft, and checklist

**Description:** Document filters, charts, the heatmap, downloadable CSV and JSON reports, and remaining unavailable household. Mark E4 present only after the criteria pass. PDF and XLSX stay unclaimed.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe reporting behaviour and remaining unavailable household
- [x] Feature checklist records E4 as reporting and notes that PDF and XLSX stay unclaimed
- [x] Docs do not claim merchant filters, household reports, production deploy, or sample charts

**Verification:**

- [x] Manual check: docs do not claim PDF, XLSX, household reports, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 8, Task 12

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 14: Review reporting against the spec

**Description:** Run the reporting success criteria and fix gaps without expanding into PDF, XLSX, merchant filters, saved report definitions, household reports, sample charts, or paid services.

**Acceptance criteria:**

- [x] Spec success criteria 1–12 pass
- [x] No PDF, XLSX, charting library, merchant filter, saved report definition, household report, sample chart, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose reporting path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 13

**Files likely touched:**

- Reporting files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
