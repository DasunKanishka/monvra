# Spec: report-downloads — V1

Status: approved  
Approved: 2026-12-26  
Module: `report-downloads`  
Depends on: `reporting`  
Intent: `docs/intent/monvra.md`  
Module intent: `docs/intent/report-downloads.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`  
Prior reporting contract: `spec/SPEC-reporting.md`  
Household contract: `spec/SPEC-household.md`

## Assumptions

1. This module adds PDF and XLSX downloads of the filtered overview report. Both files reuse `buildOverviewReport` and its existing inclusion, refund, split, exclusion, and stored FX rules. The contents of the existing CSV and JSON reports stay unchanged.
2. The Node API generates both files in memory and returns them as attachments. Monvra does not store generated files in the database, file storage, browser storage, or the service worker. The browser releases temporary object URLs after the download. A download writes no journal, changes no balance, and adds no audit record, matching the existing report downloads.
3. Both endpoints use the existing enrolled-session and workspace gates. Owner, administrator, editor, and viewer members can download reports from the selected workspace. Non-members and removed members cannot. A missing `X-Monvra-Workspace` header uses the personal workspace.
4. Downloads use the filters of the last successfully loaded overview report. Changing filter controls without applying them does not change the download. If the user changes filters and has not applied them, Reports tells the user that downloads use the previously applied filters. Downloads are disabled before the first successful load and while the overview is loading. A failed load disables downloads until a load succeeds.
5. The current CSV and JSON controls are plain links, which do not send the workspace header. Their account, category, and tag parameters also follow the current form values. This module changes all four Reports download controls to use workspace-aware `fetch` and the applied filters. The browser captures the workspace when the download starts. If the user switches workspaces before the response arrives, the old response is discarded.
6. The server resolves account, category, and tag names only within the selected workspace, including archived records. An unselected filter is written as `All accounts`, `All categories`, or `All tags`. An identifier that does not resolve within the selected workspace is written as `Unavailable account`, `Unavailable category`, or `Unavailable tag`, without revealing another workspace's name. Distinct categories with the same name remain separate rows.
7. Both files identify the selected workspace, the reporting currency, the user's timezone, and the generation time. They contain five sections: summary and filters; spend by category, including uncategorised spend; daily expenses; prior-range comparison; and unconverted amounts. Unconverted amounts show only the original amount and currency, without transaction identifiers.
8. Money remains integer minor units during calculation. Displayed amounts use the currency exponent from the currency catalogue, including currencies with zero or three decimal places. Unconverted amounts use their own currency's exponent. If unconverted amounts exist, both files state near the summary that the converted totals exclude those amounts.
9. The PDF is an A4 document with selectable text, page numbers, wrapped long names, and repeated table headers across pages. It includes a simple bar chart of category spending with labelled amounts. Negative category amounts caused by refunds keep their signed values. The PDF supports Latin text and Sinhala and Tamil names using bundled, licence-compatible fonts. If a name contains a character the bundled fonts cannot render, the PDF download fails with an explanation that directs the user to XLSX, rather than silently dropping or replacing characters. XLSX preserves Unicode names.
10. The XLSX workbook has five sheets, one per section, with bold frozen header rows and readable column widths. Amounts are numeric major-unit cells with currency-specific formatting, and each sheet that contains amounts has a currency column. An additional column stores the exact integer minor units. Excel preserves 15 significant digits; if an amount exceeds that precision, its major-unit cell is written as exact decimal text and the exact minor-unit cell is also text. User-entered names are always plain text cells, never formulas or hyperlinks.
11. An empty report can still be downloaded. Both files state that there are no posted report figures for the applied filters. The PDF omits the chart when there is no category spending.
12. PDF and XLSX downloads are limited to 3,660 inclusive days, about ten years, because the overview creates one daily row per day. A longer range returns an error asking the user to choose a shorter range. The file is never silently truncated. Invalid calendar dates also return an error. Existing overview, CSV, and JSON API limits stay unchanged.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. Work stays on `develop`, and `master` stays protected. The app stays undeployed. Circle onboarding stays blocked until legal review. Pilot recurring cost stays USD 0 / LKR 0.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Let the product owner and authorised workspace members download the filtered overview report as a readable PDF or as an XLSX workbook for further analysis.

Success means an enrolled user can filter Reports, download both formats, and find the same figures as on screen, with readable names and currencies. A household viewer can download that household's report. A failed download shows an error and does not save an error response as a file.

## Tech Stack

- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, existing enrolled-session and workspace gates
- Persistence: existing PostgreSQL tables for Docker/local. No new tables or migrations
- XLSX: existing `exceljs` `4.4.0` (MIT), which documents `workbook.xlsx.writeBuffer()`. Its last tagged release is older, as recorded in `docs/research/SPREADSHEET-LIBRARY.md`; reuse avoids adding another spreadsheet library
- PDF: proposed `pdfkit` `0.21.0` (MIT), which supports embedded fonts, vector graphics, and multi-page documents. Its direct dependencies `png-js`, `fontkit`, and `linebreak` are MIT
- Fonts: Inter (OFL-1.1), already used by the web app, plus bundled official TrueType files of Noto Sans Sinhala and Noto Sans Tamil (OFL-1.1). The originally proposed Fontsource packages provided only WOFF2, which PDFKit could not embed; see `docs/research/REPORT-DOWNLOAD-LIBRARIES.md`
- UI: existing React Reports panel and workspace-aware `fetch`
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

Before adding dependencies, record and verify their licences, transitive licences, security audit results, Node 22 and Docker compatibility, and Sinhala and Tamil rendering. Approval of this spec permits these proposed packages only if those checks pass. If a check fails, stop and ask before choosing a replacement. All dependencies and fonts must remain compatible with `AGPL-3.0-or-later`. No hosted conversion service or headless browser is used at runtime. Cloudflare Workers generation is not claimed.

## Commands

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
apps/api/src/reporting.ts                  → existing report query and reporting routes
apps/api/src/report-downloads.ts           → PDF and XLSX generation and resolved report labels
apps/api/src/report-downloads.test.ts      → generated file content tests
apps/api/src/app.reporting.test.ts         → reporting API and access tests
apps/api/assets/                           → bundled fonts and licence notices, if copied there
apps/web/src/components/reporting/         → Reports download controls and component tests
apps/web/e2e/                              → reporting and report-download browser tests
docs/research/                             → PDF library and font verification
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

File names may change at implementation if the meaning stays the same. `packages/domain` remains host-independent and does not import file-generation libraries.

Additive routes:

- `GET /api/reports/download.pdf`
- `GET /api/reports/download.xlsx`

Both accept the existing `fromOn`, `toOn`, `accountId`, `categoryId`, and `tagId` query parameters. Responses use `application/pdf` or `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, an attachment filename such as `monvra-report-2026-12-01-to-2026-12-31.pdf`, and `Cache-Control: no-store`. Filenames contain no user-entered names.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type ReportDownloadFormat = 'pdf' | 'xlsx';

export type ReportDownloadAmount = {
  amountMinor: number;
  currency: string;
  minorUnit: number;
};

export function decimalAmount(input: ReportDownloadAmount): string {
  // format integer minor units exactly, using the currency exponent
}
```

Rules:

- Calculate and compare money as integer minor units. Convert to a numeric spreadsheet cell only when writing the XLSX file.
- Resolve all names with parameterised queries scoped to the authorised workspace.
- Keep projections and unrelated report sections out of these files.
- Never log workspace names, account names, category names, tag names, balances, report totals, or generated file contents.

## Testing Strategy

- Unit: PDF output is a valid PDF with the expected text, chart, and multiple pages; long names wrap; Latin, Sinhala, and Tamil names render; unsupported PDF characters fail clearly; XLSX read back with ExcelJS has the five sheets and numeric amounts; negative amounts, zero-, two-, and three-decimal currencies, and amounts beyond Excel precision remain exact; formula-like names remain text; empty reports and unconverted amounts are labelled
- API/integration: unauthenticated requests return 401; signed-in without TOTP returns 403; each date, account, category, and tag filter affects both files; household viewers can download; non-members and removed members cannot; foreign identifiers do not reveal foreign names; invalid and oversized ranges return 400; responses are attachments with `Cache-Control: no-store`; downloads write no journal and change no balance
- Component: all four download controls send the selected workspace and applied filters; unapplied filter changes are explained; loading and error states disable or report failures correctly; failed responses do not create files; switching workspaces discards an in-flight download; object URLs are released
- E2E: enrolled user posts synthetic LKR income and expenses, applies filters, downloads PDF and XLSX, and verifies their contents; a household viewer downloads the household report; existing CSV and JSON downloads still work; keyboard can download; axe or equivalent runs on Reports; desktop and mobile layouts show the controls
- Visual: render generated single-page and multi-page PDFs and inspect them for clipping, overlap, and missing glyphs
- Docker: Compose path generates both files against PostgreSQL using the packaged fonts
- Fixtures: synthetic books only

Do not claim a check passed unless it was run.

## Boundaries

- Always: reuse existing report figures; require an enrolled TOTP session; enforce workspace membership on the server; use the selected workspace and applied filters; label unconverted amounts; write spreadsheet text as text; generate files locally without storing them; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a dependency or font other than those proposed here; adding a dependency whose licence is unclear; changing the range limit; storing generated files; changing existing CSV or JSON file contents; deploying
- Never: write a journal from a report; invent an FX rate or missing total; include individual transactions, payees, descriptions, or notes; reveal names from another workspace; send report data to an external service; cache generated reports; treat UI hiding as access control; silently omit rows or unsupported characters; log report contents

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can download the filtered overview report as PDF and XLSX from Reports, including when the report is empty.
3. Both files contain the applied filters and all five sections, with the same figures as the existing overview report for those filters.
4. The PDF shows formatted currency amounts, a labelled category spending chart, and readable tables across multiple pages.
5. The XLSX has separate sheets, preserves exact amounts, and stores user-entered names as plain text.
6. Missing FX snapshots remain visible as unconverted amounts in their original currencies.
7. All four Reports download controls use the selected workspace and the applied filters. The contents of CSV and JSON files remain unchanged.
8. Every workspace role that can read reports, including viewers, can download. Unauthenticated requests, unverified sessions, and non-members fail closed.
9. Downloads are not stored or cached, write no journal, and change no balance. Failures show an accessible error and can be retried.
10. Local Docker generates both files without external network requests.
11. Security model, privacy draft, feature checklist, README, and CHANGELOG describe PDF and XLSX report downloads. E4 records these formats only after these criteria pass. The reporting spec is updated to reference this module after it ships.
12. No mandatory paid service is added. New packages and fonts are AGPL-compatible. Routine logs contain no report contents.
13. Hardening remains the next module. PDF statement import remains unavailable.

## Out of Scope (Deferred)

- Individual transactions, payees, descriptions, and notes — existing transaction exports cover these
- Budget, cash-flow, investment, and business report downloads
- Saved report definitions, stored report files, share links, and scheduled report emails
- Password-protected or digitally signed files
- Public developer API report downloads
- Native XLSX charts and formulas
- PDF statement import
- Translation files
- Production Cloudflare deploy
- Hardening — next module

## Open Questions

None blocking if these assumptions are accepted: server-generated files; the proposed PDF library and fonts; Sinhala and Tamil support in the PDF; a 3,660-day limit; and correcting the existing CSV and JSON controls to use the selected workspace and applied filters.
