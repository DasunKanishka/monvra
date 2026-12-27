# Spec: import-export — V1

Status: approved  
Approved: 2026-12-24  
Module: `import-export`  
Depends on: `ledger`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns statement-file import, CSV column mapping, duplicate detection, reversible import batches, CSV and JSON interchange export of posted books, and a bounded migration path. Ledger posting rules, derived balances, reconciliation, budgets, tags, merchant rules, reports, and bank aggregation stay in their own modules. Import writes ledger journals; it does not keep a second set of books.
2. Import and export records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control.
3. V1 parsers are CSV, OFX, QFX, QIF, CAMT.053, and MT940. CSV uses per-file column mapping. There is no shared Sri Lankan retail CSV schema. OFX and QFX share the OFX-family parser; QFX extensions that the parser does not understand are reported, never silently dropped. PDF import stays CONDITIONAL and is not a V1 success criterion. XLS and XLSX stay out until a maintained, licence-compatible library is verified.
4. Import is preview-then-commit. The user chooses the destination financial account, reviews mapped lines, and commits a batch. Uncommitted previews do not change derived balances. A failed commit posts no partial journal.
5. Each imported line becomes a same-currency income or expense on the destination account, using that account’s currency. A line whose currency differs from the account fails closed. Automatic transfer matching, card-payment detection, and split suggestion stay out of V1. The user can skip a preview line. Skipped lines do not post.
6. Duplicate detection uses a unique fingerprint per financial account. Re-importing the same file, or a later overlapping statement, skips fingerprints already posted for that account and does not change balances. The fingerprint covers account id, posted date, signed minor-unit amount, currency, and a normalised description.
7. A committed batch is reversible. Reversal writes reversing journals for the transactions that batch posted and leaves history in place. It does not silently delete posted rows.
8. Money stays integer minor units. Amounts are parsed from decimal strings using the currency exponent. Original amount, currency, and raw description stay on the user-facing transaction. Payee may copy the raw description until `intelligence` owns merchant normalisation.
9. Uncategorised imported lines use the existing system uncategorised income or expense accounts. The user may assign an existing posting category during preview. Budget amounts and tags stay in `budgeting`.
10. Raw statement files are stored only as long as needed for preview and commit. After a successful commit or an explicit discard, the raw file is deleted. The batch keeps the file hash, parser, account, fingerprints, and status. Logs never contain statement bodies, payees, notes, balances, or full posting payloads.
11. V1 migration is a Monvra JSON restore of a previous Monvra books export, plus CSV or JSON download of posted transactions. Actual Budget and Firefly III importers stay deferred until their current export docs are read and unsupported fields can be preserved or reported. Restore never invents sample books.
12. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic statement files only. This module does not request bank credentials, scrape internet banking, deploy Cloudflare, buy a domain, or create a paid service. Work stays on `develop`. `master` stays protected.
13. Pilot recurring cost stays USD 0 / LKR 0. Import, export, and restore endpoints require an enrolled TOTP session.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy file path into the ledger before budgets or reports exist: upload a statement the bank can actually produce, map what the file does not name, preview the posting effect, skip duplicates, commit a reversible batch, and download the resulting books without mixing sample data into real accounts.

The user of this module is the product owner, running Monvra locally first. Success means they can import a synthetic CSV or OFX-family statement into an existing account, see duplicates skipped, reverse a bad batch, export posted transactions as CSV and JSON, restore a Monvra JSON books export, and still see honest unavailable states for budgets and reports. PDF import is not claimed. B2 can be marked present only after these criteria pass. B3 stays incomplete while Actual and Firefly migration remain deferred.

## Tech Stack

Accepted from research, ledger, ADR-003, ADR-004, and ADR-007. No bank-aggregation SDK and no PDF extraction library in V1.

- Domain: host-independent parsers, amount and date parsing, fingerprinting, and batch rules in `packages/domain` or a host-independent import module that domain tests can run without Cloudflare, D1, R2, Hono, or React
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- Files: existing `@monvra/infra-files` store for temporary statement text; local filesystem adapter for dogfood
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Adding a parser or spreadsheet dependency is ask-first.

## Commands

Existing identity, FX, and ledger commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → parsers, fingerprints, and import-batch rules
packages/infra-db/migrations/        → import-export SQL for Postgres and D1
packages/infra-files/                → temporary statement storage
apps/api/src/                        → import, export, and restore routes behind the enrolled-session gate
apps/web/src/                        → import preview, mapping, batch history, and download surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `import_batch`: owner user id, financial account id, file hash, parser, status (`preview` \| `committed` \| `reversed` \| `discarded`), created-at UTC
- `import_line`: batch id, source row number, raw description, posted date, signed amount minor units, currency, fingerprint, skip flag, duplicate flag, optional category id, posted transaction id
- `import_mapping`: owner user id, optional saved CSV column map for reuse; never a hardcoded bank schema
- ledger tables already store the posted journal and user-facing transaction

Imported transactions keep an import origin on the user-facing transaction. Account balances remain the sum of posted postings.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type ParsedStatementLine = {
  postedOn: string;
  amountMinor: number;
  currency: string;
  description: string;
  sourceRow: number;
};

export function fingerprintImportLine(input: {
  accountId: string;
  postedOn: string;
  amountMinor: number;
  currency: string;
  description: string;
}): string {
  // hash of account, date, signed minor units, currency, and normalised description
}
```

Rules:

- Parse money from a decimal string into integer minor units. Do not persist `Number` floats.
- Treat CSV as user-mapped. Do not hardcode one bank’s column names as the only accepted layout.
- Fail closed when a required mapped field is missing, a date cannot be parsed, or a currency does not match the destination account.
- Preview never posts. Commit posts atomically. Duplicate fingerprints skip rather than double-post.
- Never log statement bodies, payees, notes, balances, or full posting payloads.
- Budgets and reports stay unavailable after import-export ships.

## Testing Strategy

- Unit: CSV mapping, OFX/QFX parse, QIF parse, CAMT.053 parse, MT940 parse, integer amount parsing, fingerprint stability, duplicate skip, skipped line does not post, currency mismatch fails closed, domain import boundary
- API/integration: unauthenticated import returns 401; signed-in without TOTP returns 403; preview does not change balances; commit posts income and expense; re-import skips duplicates; reverse restores the previous derived balance; another user cannot read these rows; export downloads CSV and JSON; restore accepts a Monvra JSON books export; deletion removes import records with the account
- Component: empty import state, mapping form, preview table, duplicate and skip states, reverse confirmation, download controls, budgets and reports still unavailable
- E2E: enrolled user imports a synthetic LKR CSV into a cash account, sees the derived balance, re-imports without doubling, reverses the batch; keyboard can complete mapping and commit; budgets and reports remain unavailable
- Accessibility: axe or equivalent on import screens; WCAG 2.2 AA remains the target
- Docker: Compose path can preview, commit, and reverse a synthetic statement against PostgreSQL
- Fixtures: synthetic files only. No real customer statements, credentials, or sample books in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; preview before posting; post imported lines through ledger journals; skip duplicate fingerprints; reverse batches with reversing journals; require an enrolled TOTP session; filter import rows by owner; delete raw statement files after commit or discard; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a parser or spreadsheet dependency; storing raw statements after commit; PDF import; Actual or Firefly migration; changing fingerprint fields after batches exist; deploying; adding a dependency whose licence is unclear
- Never: request or store bank passwords; scrape internet banking; use floating-point currency arithmetic; invent amounts or dates; silently drop unreadable fields; post a preview; double-post a duplicate fingerprint; treat UI hiding as access control; implement budgets, tags, reports, households, or API keys in this module; show fake financial data; mix sample books into a real workspace; use real customer statements in tests

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can upload a synthetic CSV, map date, amount, and description columns, preview the lines, and commit them to an existing financial account.
3. An enrolled user can import synthetic OFX or QFX, QIF, CAMT.053, and MT940 files for an existing account. Unreadable required fields fail closed and are reported.
4. Preview does not change derived balances. Commit posts balanced journals. A failed commit leaves no partial journal.
5. Re-importing the same statement, or an overlapping statement with the same fingerprints, skips duplicates and does not change balances.
6. The user can skip a preview line. A skipped line does not post.
7. Reversing a committed batch writes reversing journals and restores the previous derived balances. Posted history stays in place.
8. Imported lines keep original amount, currency, and raw description. Uncategorised lines use the system uncategorised accounts. A currency that does not match the destination account fails closed.
9. Unauthenticated import and export requests fail closed. A password-only or otherwise unverified session cannot read or write import records. One user cannot read another user’s batches.
10. The signed-in user can download posted transactions as CSV and JSON. Account export includes import batches. Password-confirmed deletion removes those import records. Raw statement files are gone after commit or discard.
11. An enrolled user can restore a Monvra JSON books export into an empty workspace of their own. Restore does not invent sample books and does not overwrite another user’s rows.
12. The signed-in shell can open the import surface. Budgets and reports remain unavailable. Empty books stay empty until the user imports or posts. No fake balances appear.
13. Import migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
14. Security model, privacy draft, feature checklist, README, and CHANGELOG describe import, mapping, dedupe, reversible batches, and remaining unavailable modules. B2 can be marked present only after these criteria pass. B3 stays incomplete while third-party migration remains deferred. PDF import is not claimed.
15. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record batch commit and reverse without writing statement bodies, payees, or balances into routine logs.

## Out of Scope (Deferred)

- PDF statement extraction — CONDITIONAL, reliability not verified
- XLS and XLSX parsers — licence and library check first
- Actual Budget and Firefly III migration — current export docs still need a specification pass
- Automatic transfer, card-payment, or split detection
- Merchant normalisation and categorisation rules — `intelligence`
- Envelope budgets, tags, and watchlists — `budgeting`
- Charts and downloadable reports — `reporting`
- Automated bank aggregation — excluded from V1
- Binary attachments
- Production Cloudflare deploy
- Conflict-free offline import across devices or household members

## Open Questions

None blocking. Approval accepted the V1 parser set, income-or-expense posting, deletion of raw statement files after commit or discard, Monvra JSON restore plus CSV/JSON download, and per-user ownership until `household`.
