# Spec: third-party-migration — V1

Status: approved  
Approved: 2026-12-25  
Module: `third-party-migration`  
Depends on: `import-export`, `ledger`, `budgeting`, `household`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Prior import contract: `spec/SPEC-import-export.md`  
Prior spreadsheet contract: `spec/SPEC-spreadsheet-import.md`

## Assumptions

1. This module owns Actual Budget and Firefly III migration into Monvra. CSV, OFX, QFX, QIF, CAMT.053, MT940, XLSX, duplicate fingerprints, reversible statement batches, CSV/JSON export, and Monvra JSON restore stay in `import-export` and `spreadsheet-import`. Ledger posting, workspace membership, budgets, tags, planning, intelligence, and reports stay in their own modules. A migration preview writes no journal and creates no account, category, budget, or tag.
2. V1 source files are the official exports the user answered: an Actual Budget export zip containing `db.sqlite` and `metadata.json`, and Firefly III CSV exports. Firefly transactions CSV is required. Firefly accounts, categories, budgets, and tags CSVs are optional companions. Actual per-account register CSVs, YNAB, and live API pulls stay out.
3. Migration lands only in the selected workspace, and only when that workspace has no financial account. This is the same empty-workspace rule as Monvra JSON restore. A workspace that already has a financial account fails closed. Migration does not merge into existing books and does not overwrite another member's personal workspace.
4. The user previews the mapped books and the unsupported-field report, then commits. Preview does not change derived balances. Commit is atomic: a failed commit leaves the workspace empty. After commit, the imported books are ordinary Monvra records. Statement-batch reverse does not undo a migration. Undoing a migration is leaving the workspace empty again through existing deletion paths, or restoring a Monvra JSON export into a new empty workspace.
5. V1 imports accounts, transactions, categories, budgets, tags, and opening balances. Transfers and splits are imported when the source export contains them, because they are ledger posting kinds. Rules, bills, recurring items, savings goals or piggy banks, loans, schedules, bank-sync metadata, attachments, and other unsupported fields are listed in the preview report. They are not imported and not silently dropped.
6. Money stays integer minor units. Actual amounts are documented as integers multiplied by 100, whatever the currency. Firefly amounts are decimal strings. Both convert through the destination currency exponent. A currency with no usable exponent, or an amount with extra fraction digits, fails closed. Posted amounts keep original currency.
7. Currency comes from the source when present: Firefly `currency_code` or `defaultCurrencyCode` in Actual metadata. A missing source currency uses the signed-in user's primary-currency preference. A later row whose currency does not match its destination account fails closed. Cross-currency transfers use the existing FX snapshot path. A missing rate fails closed.
8. Actual `date` integers of the form `YYYYMMDD` become ISO dates. Firefly `date` values keep the calendar date from the exported timestamp. An unreadable date fails closed. Tombstoned Actual rows are omitted and counted in the report. Uncleared or reconciled flags map when present.
9. Account kind is mapped from source type: cash-like names or Actual types become `cash` or `bank`; Firefly liability accounts whose role is a credit card become `credit_card`. An unmapped loan, mortgage, or other liability is reported as unsupported and is not imported. Closed or archived source accounts import as archived. Firefly revenue and expense accounts are not copied as financial accounts; they inform category kind.
10. A category used only on income becomes an income category. A category used only on expense becomes an expense category. A category used on both, or a Firefly category with no transaction use, is reported and is not invented. Uncategorised imported lines use the existing system uncategorised accounts. Budget periods are monthly in the user's timezone unless a Firefly budget row names an inclusive start and end. Tags attach to imported transactions when the source names them.
11. Firefly UI `/export` may provide only a transactions CSV. Missing companion CSVs do not fail the migration: accounts are taken from transaction source and destination names, categories from used category names, tags from used tag names, and budgets are omitted and reported. Extra CSV columns that Monvra does not map are reported.
12. Adding a zip or SQLite library is ask-first. Chosen packages must be maintained and compatible with `AGPL-3.0-or-later`. If no such library can be verified, this module stops and reports the gap. Encrypted, unreadable, oversized, or incomplete Actual zips fail closed. `FileStore` may keep upload bytes as base64 until commit or discard, then delete them. Logs never contain export bodies, payees, notes, balances, or full posting payloads.
13. Migration follows the selected workspace and membership. A viewer cannot preview or commit. A missing `X-Monvra-Workspace` header uses the personal workspace. One member cannot migrate into another member's personal books. Migration requires an enrolled TOTP session.
14. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic zips and CSVs only. This module does not deploy Cloudflare, buy a domain, request Actual or Firefly credentials, scrape those apps, or insert sample books. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Hardening stays last.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Let the product owner move an existing Actual Budget or Firefly III file into an empty Monvra workspace without inventing figures: preview accounts, transactions, categories, budgets, tags, and opening balances, read every unsupported field, then commit ordinary ledger and budget records.

The user of this module is the product owner, running Monvra locally first. Success means they can migrate a synthetic LKR Actual zip and a synthetic LKR Firefly CSV set into empty workspaces, see derived balances that match the source postings, keep unsupported rules and bills visible in the report, and still restore a Monvra JSON export the current way. Existing statement import continues to work.

## Tech Stack

Accepted from research, import-export, ledger, budgeting, household, ADR-003, and ADR-004. No Actual or Firefly SDK.

- Domain: host-independent mapping of already-extracted Actual rows and Firefly CSV rows onto Monvra accounts, categories, transactions, budgets, and tags in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session and workspace gates
- Persistence: existing ledger, budget, tag, and workspace tables. A migration record may store source, file hash, and status. No sample rows
- Files: existing temporary statement store, extended if needed for zip or multi-file CSV bytes until commit or discard
- UI: existing import surface, with Actual and Firefly migration beside the current restore path
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No paid conversion SaaS. Application dependencies must remain compatible with `AGPL-3.0-or-later`.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform, and spreadsheet-import commands remain.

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
packages/domain/src/                 → Actual and Firefly row mapping, amount and date conversion
packages/infra-db/migrations/        → migration-record SQL for Postgres and D1, if a new table is required
packages/infra-files/                → temporary migration-file storage
apps/api/src/                        → migration preview and commit behind the enrolled-session gate
apps/web/src/                        → import surface: Actual zip and Firefly CSV upload, preview, report, commit
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, Better Auth, or a zip or SQLite library.

Suggested records, named at implementation if the meaning stays the same:

- `migration_batch`: workspace id, actor user id, source (`actual` \| `firefly`), file hash, status (`preview` \| `committed` \| `discarded`), created-at UTC
- `migration_report_item`: batch id, source kind, source id or row, reason, whether the row was imported

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type MappedMigrationTransaction = {
  postedOn: string;
  amountMinor: number;
  currency: string;
  description: string;
  kind: 'income' | 'expense' | 'transfer' | 'opening_balance';
  sourceRow: number;
};

export function convertActualAmount(input: {
  amountTimes100: number;
  currency: string;
}): number | null {
  // Actual stores amount * 100; convert with the destination exponent
}
```

Rules:

- Parse money into integer minor units. Do not persist `Number` floats.
- Preview never posts. Commit writes through the existing ledger and budgeting paths.
- Report unsupported fields. Do not silently drop them.
- Fail closed when a required date, amount, account, or currency cannot be mapped.
- Never log export bodies, payees, notes, balances, or full posting payloads.

## Testing Strategy

- Unit: Actual date and amount conversion, Firefly decimal amount parsing, transfer and split mapping, opening-balance mapping, unsupported-field reporting, currency mismatch fails closed, domain import boundary
- API/integration: unauthenticated migration preview returns 401; signed-in without TOTP returns 403; preview does not change balances; commit into an empty workspace posts LKR books; a non-empty workspace is rejected; a viewer cannot migrate; another member cannot migrate into a personal workspace; raw upload bytes are gone after commit or discard
- Component: Actual and Firefly upload, preview table, unsupported-field report, empty-workspace error, existing CSV import and Monvra JSON restore still work
- E2E: enrolled user migrates a synthetic LKR Actual zip into an empty workspace, sees the derived balance, and sees at least one reported unsupported field; keyboard can preview and commit
- Accessibility: axe or equivalent on the migration screen; WCAG 2.2 AA remains the target
- Docker: Compose path can preview and commit a synthetic Actual zip or Firefly CSV set against PostgreSQL
- Fixtures: synthetic zips and CSVs only. No real Actual, Firefly, or customer exports

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; preview before posting; post through the existing ledger path; require an empty selected workspace; report unsupported fields; require an enrolled TOTP session; honour workspace membership; delete raw migration files after commit or discard; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a zip or SQLite library; storing raw exports after commit; mapping rules, bills, goals, or loans; merging into a non-empty workspace; deploying; adding a dependency whose licence is unclear
- Never: request or store Actual or Firefly passwords; scrape those apps; persist floating-point currency; invent amounts, dates, or categories; silently drop unreadable or unsupported fields; post a preview; treat UI hiding as access control; show fake financial data; mix sample books into a real workspace; use real customer exports in tests

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can upload a synthetic Actual Budget zip, preview mapped accounts, transactions, categories, budgets, tags, and opening balances, read the unsupported-field report, and commit into an empty selected workspace.
3. An enrolled user can upload a synthetic Firefly III transactions CSV, with optional accounts, categories, budgets, and tags CSVs, preview the same mapped set, and commit into an empty selected workspace.
4. Preview does not change derived balances. Commit posts balanced journals through the existing ledger path. A failed commit leaves the workspace empty.
5. A workspace that already has a financial account rejects migration. Monvra JSON restore still works only in an empty workspace.
6. Imported lines keep original amount, currency, and raw description. Transfers are not income or expense. Splits sum to the original amount. Opening balances post against opening-balance equity.
7. Rules, bills, recurring items, goals or piggy banks, loans, and other unsupported fields appear in the report and are not imported. A tombstoned Actual row is omitted and counted.
8. Unauthenticated migration fails closed. A password-only session cannot migrate. A viewer cannot migrate. One member cannot migrate into another member's personal workspace.
9. Raw migration files are gone after commit or discard. Account export includes the imported books. Password-confirmed deletion still removes those records.
10. The signed-in import surface offers Actual and Firefly migration beside existing statement import and Monvra JSON restore. Empty books stay empty until the user migrates, imports, or posts. No fake balances appear.
11. Migration SQL runs on PostgreSQL if a schema change is required. D1 migration SQL exists if a schema change is required, even though cloud deploy stays unrun.
12. Security model, privacy draft, feature checklist, README, and CHANGELOG describe Actual and Firefly migration and remaining later modules. B3 can be marked present only after these criteria pass.
13. No mandatory paid service is added. Any zip or SQLite package is AGPL-compatible. Audit events record migration commit without writing export bodies, payees, or balances into routine logs.
14. Existing CSV, OFX-family, and XLSX import still works. Recurrence detection, loan payoff, long-term planning, report downloads, and hardening stay later.

## Out of Scope (Deferred)

- YNAB 4 or YNAB 5 import
- Live Actual or Firefly API sync, or stored third-party credentials
- Mapping intelligence rules, planning bills, goals, or loans
- Merging a migration into a workspace that already has accounts
- PDF statement extraction
- Recurrence detection — `recurrence-detect`
- Snowball and avalanche planners — `loan-payoff`
- Long-term scenarios and Monte Carlo — `long-term-planning`
- Report PDF and XLSX downloads — `report-downloads`
- Production Cloudflare deploy
- Independent tested backups — `hardening`
- Translation files
- Sample or demo exports in a real workspace

## Open Questions

None blocking if these assumptions are accepted: official Actual zip and Firefly CSV exports only, empty selected workspace only, preview then commit, accounts through tags and opening balances imported, unsupported fields reported, money stays integer minor units, a licensed zip or SQLite library is chosen at implementation, and hardening stays last.
