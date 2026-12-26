# Tasks: report-downloads — V1

Status: approved  
Approved: 2026-12-26  
Source spec: `spec/SPEC-report-downloads.md`  
Plan: `tasks/plan.md`

Write a failing test before each behaviour change. Use synthetic books only. Work on `develop`; do not deploy or push without approval.

## Task 1: Verify and add the PDF library and fonts

**Description:** Verify the proposed PDF library and fonts before building the feature, with particular attention to Sinhala and Tamil rendering.

**Acceptance criteria:**

- [x] `docs/research/REPORT-DOWNLOAD-LIBRARIES.md` records licences for PDFKit, its transitive dependencies, the three font packages, and existing ExcelJS, together with security audit results
- [x] Approved packages are pinned in `@monvra/api`: `pdfkit` `0.21.0`, `@fontsource/inter` `5.3.2`, `@fontsource/noto-sans-sinhala` `6.0.0`, and `@fontsource/noto-sans-tamil` `6.0.0`, plus pinned PDFKit types if needed
- [x] A generated sample PDF renders mixed Latin, Sinhala, and Tamil names correctly on Node 22
- [x] A repeatable way to inspect PDF text and appearance is identified using existing tools
- [x] Work stops for a decision if a licence, audit, compatibility, or rendering check fails

**Verification:**

- [x] Run `pnpm audit` and inspect the licences of the installed dependency trees
- [x] Generate a sample PDF and visually inspect it
- [x] `pnpm --filter @monvra/api typecheck`

**Dependencies:** None

**Files likely touched:**

- `docs/research/REPORT-DOWNLOAD-LIBRARIES.md`
- `apps/api/package.json`
- `pnpm-lock.yaml`

**Estimated scope:** Medium: 3 files

## Task 2: Build the shared labelled report model

**Description:** Build one labelled download model from the existing overview report, resolving names and currency exponents within the authorised workspace.

**Acceptance criteria:**

- [x] The model includes workspace, currency, timezone, generation time, applied filters, and all existing overview figures
- [x] Names, including archived records, resolve only within the authorised workspace; unselected filters show `All …`, and unresolved identifiers show a generic unavailable label
- [x] Duplicate category names remain separate rows
- [x] Exact decimal formatting supports negative amounts and zero-, two-, and three-decimal currencies
- [x] Validation rejects invalid calendar dates, inverted ranges, and ranges over 3,660 days, and accepts a range of exactly 3,660 days

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/report-downloads.test.ts`
- [x] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Task 1

**Files likely touched:**

- `apps/api/src/report-downloads.ts`
- `apps/api/src/report-downloads.test.ts`
- `apps/api/src/reporting.ts`

**Estimated scope:** Medium: 3 files

## Checkpoint: Foundation

- [x] Dependency licences and audit results are recorded
- [x] A sample PDF renders Latin, Sinhala, and Tamil names correctly
- [x] Resolved labels stay within the authorised workspace

## Task 3: Generate the five-sheet XLSX workbook

**Description:** Generate an in-memory workbook with the existing ExcelJS dependency.

**Acceptance criteria:**

- [x] Reading the workbook back shows Summary, Categories, Daily expenses, Comparison, and Unconverted sheets with the model's figures
- [x] Sheets have bold frozen headers, readable column widths, currency columns, numeric amounts, and exact minor-unit columns
- [x] Amounts beyond Excel's 15 significant digits are preserved as exact text
- [x] Unicode and formula-like names remain plain text, with no formulas or hyperlinks
- [x] Empty reports and unconverted amounts are clearly labelled

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/report-xlsx.test.ts`
- [x] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Task 2

**Files likely touched:**

- `apps/api/src/report-xlsx.ts`
- `apps/api/src/report-xlsx.test.ts`

**Estimated scope:** Small: 2 files

## Task 4: Generate the multi-page PDF with a category chart

**Description:** Generate an in-memory A4 PDF containing the same report sections and a labelled category spending chart.

**Acceptance criteria:**

- [x] The PDF contains selectable text for all five sections, with formatted currencies and signed negative amounts
- [x] The category chart includes labelled amounts and is omitted when there is no category spending
- [x] Long names wrap, pages are numbered, and table headers repeat across pages
- [x] Latin, Sinhala, and Tamil names render correctly; unsupported characters return an error directing the user to XLSX
- [x] Empty reports and unconverted amounts are clearly labelled

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/report-pdf.test.ts`
- [x] Visually inspect rendered single-page and multi-page PDFs for clipping, overlap, and missing glyphs
- [x] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Task 2

**Files likely touched:**

- `apps/api/src/report-pdf.ts`
- `apps/api/src/report-pdf.test.ts`

**Estimated scope:** Small: 2 files

## Task 5: Expose authorised PDF and XLSX download endpoints

**Description:** Add both download endpoints behind the existing enrolled-session and workspace read gate.

**Acceptance criteria:**

- [x] `GET /api/reports/download.pdf` and `GET /api/reports/download.xlsx` return attachments with the correct content types, date-based filenames, and `Cache-Control: no-store`
- [x] Each date, account, category, and tag filter affects both files, and figures match the existing overview
- [x] Unauthenticated requests return 401, including the fallback app; unverified sessions and non-members are refused; all four workspace roles can download; removed members are refused
- [x] Invalid requests and generation failures return errors without a partial file; logs contain only format, outcome, and duration
- [x] Downloads store no files, add no audit records, write no journal, and change no balance; existing CSV and JSON responses remain unchanged
- [x] Generators load only when requested, and the existing Worker entry still loads

**Verification:**

- [x] `pnpm exec vitest run apps/api/src/app.report-downloads.test.ts apps/api/src/app.reporting.test.ts apps/api/src/worker.test.ts`
- [x] `pnpm --filter @monvra/api build`

**Dependencies:** Tasks 3 and 4

**Files likely touched:**

- `apps/api/src/reporting.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.report-downloads.test.ts`
- `apps/api/src/log.ts` and `apps/api/src/log.test.ts`, only if additional redaction is needed

**Estimated scope:** Medium: 3–5 files

## Checkpoint: API

- [x] Both files match the existing overview report, including empty reports and unconverted amounts
- [x] Viewers can download; unauthenticated users, unverified sessions, and non-members cannot
- [x] Downloads write no journal and change no balance

## Task 6: Add workspace-aware downloads for all four formats on Reports

**Description:** Add PDF and XLSX buttons and move CSV and JSON to the same workspace-aware download behaviour.

**Acceptance criteria:**

- [x] All four buttons download from the selected workspace using the filters of the last successfully loaded overview
- [x] Reports explains when unapplied filter changes exist; an older overview response cannot replace a newer one
- [x] Downloads are disabled before the first successful load, while loading, and after a failed load
- [x] Failed downloads show an accessible error, save no file, and can be retried
- [x] Switching workspaces discards an in-flight download; object URLs are released
- [x] Controls work with the keyboard and wrap on mobile

**Verification:**

- [x] `pnpm exec vitest run apps/web/src/components/reporting/reports-panel.test.tsx apps/web/src/lib/workspace.test.ts`
- [x] `pnpm --filter @monvra/web typecheck`
- [x] Exercise downloads in the browser on desktop and mobile

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/components/reporting/reports-panel.tsx`
- `apps/web/src/components/reporting/reports-panel.test.tsx`

**Estimated scope:** Small: 2 files

## Checkpoint: Surfaces

- [x] All four controls use the selected workspace and applied filters
- [x] Loading, failure, retry, and workspace-switch cases are covered
- [x] Existing CSV and JSON file contents remain unchanged

## Task 7: Add desktop and mobile e2e coverage and verify Docker downloads

**Description:** Cover the complete download flow in Playwright and verify that the rebuilt local Docker image generates both new formats.

**Acceptance criteria:**

- [x] An enrolled user posts synthetic LKR income and expenses, applies filters, and downloads PDF and XLSX with verified contents
- [x] A household viewer downloads the household report
- [x] Existing CSV and JSON downloads still work; keyboard download and accessibility checks pass on desktop and mobile
- [x] The rebuilt Compose API generates both files against PostgreSQL using packaged fonts, without external network requests

**Verification:**

- [x] `docker compose up --build -d`
- [x] `pnpm --filter @monvra/web exec playwright test e2e/reporting.spec.ts e2e/report-downloads.spec.ts`
- [x] `curl -sS http://127.0.0.1:8787/health`

**Dependencies:** Task 6

**Files likely touched:**

- `apps/web/e2e/report-downloads.spec.ts`
- `apps/web/e2e/reporting.spec.ts`
- `apps/api/Dockerfile`, only if packaging needs a change

**Estimated scope:** Medium: 2–3 files

## Task 8: Update documentation and security and privacy records

**Description:** Document the new downloads and their privacy behaviour. Leave the final E4 checklist update until the review in Task 9.

**Acceptance criteria:**

- [x] README and CHANGELOG describe PDF and XLSX downloads and the corrected workspace and filter behaviour of all four controls
- [x] Security model and privacy draft state that files are generated locally, not stored, restricted to workspace members, and excluded from routine logs
- [x] Documentation states that hardening remains next and PDF statement import remains unavailable
- [x] The reporting spec references the new module

**Verification:**

- [x] `pnpm format:check`
- [x] Search current documentation for outdated statements that PDF and XLSX report downloads are unavailable

**Dependencies:** Task 7

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `spec/SPEC-reporting.md`

**Estimated scope:** Medium: 5 files

## Task 9: Review report downloads against the spec

**Description:** Review the complete change against all 13 success criteria, run the full quality gates, and record completion.

**Acceptance criteria:**

- [x] Each success criterion has recorded verification evidence, and any review findings are fixed and retested
- [x] All quality gates pass
- [x] E4 records PDF and XLSX downloads only after every criterion passes
- [x] The app remains undeployed, and circle onboarding remains blocked until legal review

**Verification:**

- [x] `pnpm lint`
- [x] `pnpm typecheck`
- [x] `pnpm test`
- [x] `pnpm build`
- [x] `pnpm format:check`
- [x] `pnpm test:e2e`

**Dependencies:** Task 8

**Files likely touched:**

- `docs/FEATURE-CHECKLIST.md`
- `tasks/plan.md`
- `tasks/todo.md`

**Estimated scope:** Medium: 3 files, plus any fixes required by review

## Checkpoint: Complete

- [x] Spec success criteria 1–13 are met
- [x] Lint, typecheck, unit tests, build, format check, and e2e tests pass
- [x] E4 records PDF and XLSX only after verification
- [x] Ready for review

## Verification record: 2026-12-26

Reviewed at `ea55e7a` against `spec/SPEC-report-downloads.md`. The browser test initially used a label locator that did not match the report category filter; changing it to `#report-category` fixed the test. No remaining implementation findings.

| Criterion | Evidence |
| --- | --- |
| 1 | Frozen-lockfile installation built the Docker image. `pnpm lint`, `pnpm typecheck`, `pnpm test` (631 tests), `pnpm build`, `pnpm format:check`, and `pnpm test:e2e` (42 desktop and mobile tests) passed. |
| 2 | `apps/web/e2e/report-downloads.spec.ts` downloads filtered PDF and XLSX reports on desktop and mobile. `apps/api/src/app.report-downloads.test.ts` downloads empty reports in both formats. |
| 3 | API integration tests compare every filter with the overview. Shared-model, PDF, and XLSX tests cover all five sections and resolved names. |
| 4 | `apps/api/src/report-pdf.test.ts` covers formatted signed amounts, the category chart, pagination, repeated headers, and multilingual text. Rendered single-page and multi-page PDFs were visually inspected. |
| 5 | `apps/api/src/report-xlsx.test.ts` reads back five sheets and checks exact amounts, large integers, and plain-text names. |
| 6 | Shared-model and generator tests cover unconverted amounts in their original currencies and the conversion notice. |
| 7 | `apps/web/src/components/reporting/report-downloads.test.tsx`, desktop and mobile e2e tests, and manual browser checks cover all four controls, applied filters, and household downloads. Existing CSV and JSON API code is unchanged, and reporting tests pass. |
| 8 | API integration tests cover all four roles, unauthenticated requests, unverified sessions, non-members, removed members, and foreign identifiers. |
| 9 | API tests check `Cache-Control: no-store`, unchanged journals, audit records, and balances. Component tests and manual browser checks cover failed downloads, retry, discarded downloads after switching workspaces, and released object URLs. |
| 10 | `docker compose up --build -d` succeeded. The rebuilt Node 22 image generated both formats from PostgreSQL with packaged Inter, Sinhala, and Tamil fonts while external connections were blocked; only database connections occurred. The local health endpoint reported persistence up. |
| 11 | README, CHANGELOG, security model, privacy draft, reporting spec, and E4 in `docs/FEATURE-CHECKLIST.md` describe the feature. E4 was updated after verification. |
| 12 | `docs/research/REPORT-DOWNLOAD-LIBRARIES.md` records licences and audit results. No paid service was added. API tests verify that download logs contain only format, outcome, duration, level, and message. |
| 13 | `spec/capability-map.md` places hardening next. PDF statement import remains unavailable. Work is on local `develop`, undeployed and unpushed; circle onboarding remains blocked until legal review. |
