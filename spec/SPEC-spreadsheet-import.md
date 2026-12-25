# Spec: spreadsheet-import — V1

Status: approved  
Approved: 2026-12-25  
Module: `spreadsheet-import`  
Depends on: `import-export`, `ledger`, `household`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Prior import contract: `spec/SPEC-import-export.md`

## Assumptions

1. This module owns XLS and XLSX statement import. CSV, OFX, QFX, QIF, CAMT.053, MT940, duplicate fingerprints, reversible batches, CSV/JSON export, and Monvra JSON restore stay in `import-export`. Ledger posting, workspace membership, budgets, and reports stay in their own modules. A spreadsheet preview writes no journal. A committed spreadsheet line posts through the existing ledger path.
2. Spreadsheet import reuses the existing preview-then-commit path, destination-account choice, skip, duplicate skip, category assignment, and batch reverse. It does not keep a second set of books.
3. The user maps date, amount, and description columns after choosing a worksheet. There is no hardcoded Sri Lankan bank spreadsheet schema. The first worksheet is the default. An empty workbook, a missing mapped column, or an unreadable required cell fails closed and is reported.
4. Amounts are parsed from the cell's decimal text, or from a numeric cell converted to a decimal string with the destination currency exponent. Persisted money stays integer minor units. A formula cell uses its cached value when present. A formula cell with no cached value fails closed.
5. Dates may be ISO-like text or a spreadsheet serial. A serial is converted with a documented workbook epoch. An unreadable date fails closed. The module does not invent a date.
6. A line whose currency differs from the destination account fails closed. Password-protected, encrypted, or macro-bearing workbooks fail closed. PDF import stays CONDITIONAL and is not part of this module.
7. Adding a spreadsheet library is ask-first. The chosen package must be maintained and compatible with `AGPL-3.0-or-later`. If no such library can be verified, this module stops and reports the gap. It does not scrape a workbook with an unlicensed parser.
8. Upload accepts binary spreadsheet bytes with a documented size cap. Current text-statement `contents` stays for the existing parsers. Raw spreadsheet files are stored only until commit or discard, then deleted. Logs never contain workbook bodies, payees, notes, balances, or full posting payloads.
9. Import rows follow the selected workspace and membership. A viewer cannot preview or commit. A missing `X-Monvra-Workspace` header uses the personal workspace. One member cannot import into another member's personal books.
10. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic workbooks only. This module does not deploy Cloudflare, buy a domain, request bank credentials, or insert sample books. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Spreadsheet import requires an enrolled TOTP session.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Let the product owner import a bank spreadsheet the same honest way as a CSV: choose the account and sheet, map columns, preview integer postings, skip duplicates, and commit a reversible batch.

The user of this module is the product owner, running Monvra locally first. Success means they can import a synthetic LKR XLSX into an existing account, see duplicates skipped, reverse the batch, and keep PDF import unclaimed. Existing CSV and OFX-family import continues to work.

## Tech Stack

Accepted from research, import-export, ledger, household, ADR-003, and ADR-004. No PDF extraction library.

- Domain: host-independent worksheet-to-row conversion, date and amount parsing, and reuse of existing fingerprint and batch rules in `packages/domain`
- API: existing Hono import routes, Zod at Monvra-owned HTTP boundaries, enrolled-session and workspace gates
- Persistence: existing import-batch tables. A new parser value may be stored. No sample rows
- Files: existing temporary statement store, extended to keep binary spreadsheet bytes until commit or discard
- UI: existing import surface, with worksheet choice and the same mapping form used for CSV
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No paid conversion SaaS. Application dependencies must remain compatible with `AGPL-3.0-or-later`.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, and developer-platform commands remain.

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
packages/domain/src/                 → spreadsheet row conversion, date and amount parsing
packages/infra-files/                → temporary binary statement storage
apps/api/src/                        → spreadsheet preview on the existing import routes
apps/web/src/                        → import surface: XLS/XLSX parser, sheet choice, mapping
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested import parser values: existing `csv` \| `ofx` \| `qfx` \| `qif` \| `camt053` \| `mt940`, plus `xls` and `xlsx`.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type SpreadsheetColumnMap = {
  date: string;
  amount: string;
  description: string;
};

export function parseSpreadsheetSerialDate(input: {
  serial: number;
  epoch: '1900' | '1904';
}): string | null {
  // documented epoch conversion; unreadable serials return null
}
```

Rules:

- Parse money into integer minor units. Do not persist `Number` floats.
- Treat spreadsheets as user-mapped. Do not hardcode one bank's column names.
- Fail closed when a required mapped field is missing, a date cannot be parsed, a formula has no cached value, or a currency does not match the destination account.
- Preview never posts. Commit posts atomically through the existing import path.
- Never log workbook bodies, payees, notes, balances, or full posting payloads.

## Testing Strategy

- Unit: worksheet row conversion, serial-date conversion, decimal amount parsing, formula without a cached value fails closed, password-protected workbook fails closed, fingerprint reuse, domain import boundary
- API/integration: unauthenticated spreadsheet preview returns 401; signed-in without TOTP returns 403; preview does not change balances; commit posts an LKR expense; re-import skips duplicates; reverse restores the previous derived balance; a viewer cannot import; another member cannot import into a personal workspace; raw spreadsheet bytes are gone after commit or discard
- Component: parser choice, sheet choice, mapping form, preview table, duplicate and skip states, existing CSV import still works
- E2E: enrolled user imports a synthetic LKR XLSX into a cash account, sees the derived balance, re-imports without doubling, reverses the batch; keyboard can complete mapping and commit
- Accessibility: axe or equivalent on the import screen; WCAG 2.2 AA remains the target
- Docker: Compose path can preview, commit, and reverse a synthetic XLSX against PostgreSQL
- Fixtures: synthetic workbooks only. No real customer statements

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; preview before posting; post through the existing ledger and import-batch path; skip duplicate fingerprints; reverse batches with reversing journals; require an enrolled TOTP session; honour workspace membership; delete raw spreadsheet files after commit or discard; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a spreadsheet library; storing raw workbooks after commit; PDF import; changing fingerprint fields; deploying; adding a dependency whose licence is unclear
- Never: request or store bank passwords; scrape internet banking; persist floating-point currency; invent amounts or dates; silently drop unreadable fields; post a preview; double-post a duplicate fingerprint; treat UI hiding as access control; import a password-protected or macro-bearing workbook; show fake financial data; mix sample books into a real workspace; use real customer statements in tests

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can upload a synthetic XLSX, choose a worksheet, map date, amount, and description columns, preview the lines, and commit them to an existing financial account.
3. An enrolled user can import a synthetic XLS file when the verified library supports that format. An unsupported, encrypted, or macro-bearing workbook fails closed and is reported.
4. Preview does not change derived balances. Commit posts balanced journals through the existing import path. A failed commit leaves no partial journal.
5. Re-importing the same spreadsheet, or an overlapping sheet with the same fingerprints, skips duplicates and does not change balances.
6. The user can skip a preview line. A skipped line does not post. Existing CSV, OFX, QFX, QIF, CAMT.053, and MT940 import still works.
7. Reversing a committed spreadsheet batch writes reversing journals and restores the previous derived balances.
8. Imported lines keep original amount, currency, and raw description. A currency that does not match the destination account fails closed. A formula without a cached value fails closed.
9. Unauthenticated spreadsheet import fails closed. A password-only session cannot import. A viewer cannot import. One member cannot import into another member's personal workspace.
10. Raw spreadsheet files are gone after commit or discard. Account export still includes import batches. Password-confirmed deletion still removes those records.
11. The signed-in import surface offers XLS and XLSX beside the existing parsers. Empty books stay empty until the user imports or posts. No fake balances appear. PDF import stays unclaimed.
12. Spreadsheet parser values run on PostgreSQL. D1 migration SQL exists if a schema change is required, even though cloud deploy stays unrun.
13. Security model, privacy draft, feature checklist, README, and CHANGELOG describe spreadsheet import and remaining later modules. B2 spreadsheet import can be marked present only after these criteria pass. PDF import stays unclaimed.
14. No mandatory paid service is added. The spreadsheet package is AGPL-compatible. Audit events record batch commit and reverse without writing workbook bodies, payees, or balances into routine logs.

## Out of Scope (Deferred)

- PDF statement extraction — CONDITIONAL, reliability not verified
- Actual Budget and Firefly III migration — `third-party-migration`
- Automatic transfer, card-payment, or split detection
- Report PDF and XLSX downloads — `report-downloads`
- Production Cloudflare deploy
- Independent tested backups — `hardening`
- Translation files
- Sample or demo workbooks in a real workspace

## Open Questions

None blocking if these assumptions are accepted: spreadsheet import reuses the existing preview and commit path, columns stay user-mapped, money stays integer minor units, a licensed library is chosen at implementation, PDF stays out, and hardening stays last.
