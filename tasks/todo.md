# Tasks: report-downloads — V1

Status: approved  
Approved: 2026-12-26  
Source spec: `spec/SPEC-report-downloads.md`  
Plan: `tasks/plan.md`

Write a failing test before each behaviour change. Use synthetic books only. Work on `develop`; do not deploy or push without approval.

## Task 1: Verify and add the PDF library and fonts

**Description:** Verify the proposed PDF library and fonts before building the feature, with particular attention to Sinhala and Tamil rendering.

**Acceptance criteria:**

- [ ] `docs/research/REPORT-DOWNLOAD-LIBRARIES.md` records licences for PDFKit, its transitive dependencies, the three font packages, and existing ExcelJS, together with security audit results
- [ ] Approved packages are pinned in `@monvra/api`: `pdfkit` `0.21.0`, `@fontsource/inter` `5.3.2`, `@fontsource/noto-sans-sinhala` `6.0.0`, and `@fontsource/noto-sans-tamil` `6.0.0`, plus pinned PDFKit types if needed
- [ ] A generated sample PDF renders mixed Latin, Sinhala, and Tamil names correctly on Node 22
- [ ] A repeatable way to inspect PDF text and appearance is identified using existing tools
- [ ] Work stops for a decision if a licence, audit, compatibility, or rendering check fails

**Verification:**

- [ ] Run `pnpm audit` and inspect the licences of the installed dependency trees
- [ ] Generate a sample PDF and visually inspect it
- [ ] `pnpm --filter @monvra/api typecheck`

**Dependencies:** None

**Files likely touched:**

- `docs/research/REPORT-DOWNLOAD-LIBRARIES.md`
- `apps/api/package.json`
- `pnpm-lock.yaml`

**Estimated scope:** Medium: 3 files

## Task 2: Build the shared labelled report model

**Description:** Build one labelled download model from the existing overview report, resolving names and currency exponents within the authorised workspace.

**Acceptance criteria:**

- [ ] The model includes workspace, currency, timezone, generation time, applied filters, and all existing overview figures
- [ ] Names, including archived records, resolve only within the authorised workspace; unselected filters show `All …`, and unresolved identifiers show a generic unavailable label
- [ ] Duplicate category names remain separate rows
- [ ] Exact decimal formatting supports negative amounts and zero-, two-, and three-decimal currencies
- [ ] Validation rejects invalid calendar dates, inverted ranges, and ranges over 3,660 days, and accepts a range of exactly 3,660 days

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/report-downloads.test.ts`
- [ ] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Task 1

**Files likely touched:**

- `apps/api/src/report-downloads.ts`
- `apps/api/src/report-downloads.test.ts`
- `apps/api/src/reporting.ts`

**Estimated scope:** Medium: 3 files

## Checkpoint: Foundation

- [ ] Dependency licences and audit results are recorded
- [ ] A sample PDF renders Latin, Sinhala, and Tamil names correctly
- [ ] Resolved labels stay within the authorised workspace

## Task 3: Generate the five-sheet XLSX workbook

**Description:** Generate an in-memory workbook with the existing ExcelJS dependency.

**Acceptance criteria:**

- [ ] Reading the workbook back shows Summary, Categories, Daily expenses, Comparison, and Unconverted sheets with the model's figures
- [ ] Sheets have bold frozen headers, readable column widths, currency columns, numeric amounts, and exact minor-unit columns
- [ ] Amounts beyond Excel's 15 significant digits are preserved as exact text
- [ ] Unicode and formula-like names remain plain text, with no formulas or hyperlinks
- [ ] Empty reports and unconverted amounts are clearly labelled

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/report-xlsx.test.ts`
- [ ] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Task 2

**Files likely touched:**

- `apps/api/src/report-xlsx.ts`
- `apps/api/src/report-xlsx.test.ts`

**Estimated scope:** Small: 2 files

## Task 4: Generate the multi-page PDF with a category chart

**Description:** Generate an in-memory A4 PDF containing the same report sections and a labelled category spending chart.

**Acceptance criteria:**

- [ ] The PDF contains selectable text for all five sections, with formatted currencies and signed negative amounts
- [ ] The category chart includes labelled amounts and is omitted when there is no category spending
- [ ] Long names wrap, pages are numbered, and table headers repeat across pages
- [ ] Latin, Sinhala, and Tamil names render correctly; unsupported characters return an error directing the user to XLSX
- [ ] Empty reports and unconverted amounts are clearly labelled

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/report-pdf.test.ts`
- [ ] Visually inspect rendered single-page and multi-page PDFs for clipping, overlap, and missing glyphs
- [ ] `pnpm --filter @monvra/api typecheck`

**Dependencies:** Task 2

**Files likely touched:**

- `apps/api/src/report-pdf.ts`
- `apps/api/src/report-pdf.test.ts`

**Estimated scope:** Small: 2 files

## Task 5: Expose authorised PDF and XLSX download endpoints

**Description:** Add both download endpoints behind the existing enrolled-session and workspace read gate.

**Acceptance criteria:**

- [ ] `GET /api/reports/download.pdf` and `GET /api/reports/download.xlsx` return attachments with the correct content types, date-based filenames, and `Cache-Control: no-store`
- [ ] Each date, account, category, and tag filter affects both files, and figures match the existing overview
- [ ] Unauthenticated requests return 401, including the fallback app; unverified sessions and non-members are refused; all four workspace roles can download; removed members are refused
- [ ] Invalid requests and generation failures return errors without a partial file; logs contain only format, outcome, and duration
- [ ] Downloads store no files, add no audit records, write no journal, and change no balance; existing CSV and JSON responses remain unchanged
- [ ] Generators load only when requested, and the existing Worker entry still loads

**Verification:**

- [ ] `pnpm exec vitest run apps/api/src/app.report-downloads.test.ts apps/api/src/app.reporting.test.ts apps/api/src/worker.test.ts`
- [ ] `pnpm --filter @monvra/api build`

**Dependencies:** Tasks 3 and 4

**Files likely touched:**

- `apps/api/src/reporting.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.report-downloads.test.ts`
- `apps/api/src/log.ts` and `apps/api/src/log.test.ts`, only if additional redaction is needed

**Estimated scope:** Medium: 3–5 files

## Checkpoint: API

- [ ] Both files match the existing overview report, including empty reports and unconverted amounts
- [ ] Viewers can download; unauthenticated users, unverified sessions, and non-members cannot
- [ ] Downloads write no journal and change no balance

## Task 6: Add workspace-aware downloads for all four formats on Reports

**Description:** Add PDF and XLSX buttons and move CSV and JSON to the same workspace-aware download behaviour.

**Acceptance criteria:**

- [ ] All four buttons download from the selected workspace using the filters of the last successfully loaded overview
- [ ] Reports explains when unapplied filter changes exist; an older overview response cannot replace a newer one
- [ ] Downloads are disabled before the first successful load, while loading, and after a failed load
- [ ] Failed downloads show an accessible error, save no file, and can be retried
- [ ] Switching workspaces discards an in-flight download; object URLs are released
- [ ] Controls work with the keyboard and wrap on mobile

**Verification:**

- [ ] `pnpm exec vitest run apps/web/src/components/reporting/reports-panel.test.tsx apps/web/src/lib/workspace.test.ts`
- [ ] `pnpm --filter @monvra/web typecheck`
- [ ] Exercise downloads in the browser on desktop and mobile

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/components/reporting/reports-panel.tsx`
- `apps/web/src/components/reporting/reports-panel.test.tsx`

**Estimated scope:** Small: 2 files

## Checkpoint: Surfaces

- [ ] All four controls use the selected workspace and applied filters
- [ ] Loading, failure, retry, and workspace-switch cases are covered
- [ ] Existing CSV and JSON file contents remain unchanged

## Task 7: Add desktop and mobile e2e coverage and verify Docker downloads

**Description:** Cover the complete download flow in Playwright and verify that the rebuilt local Docker image generates both new formats.

**Acceptance criteria:**

- [ ] An enrolled user posts synthetic LKR income and expenses, applies filters, and downloads PDF and XLSX with verified contents
- [ ] A household viewer downloads the household report
- [ ] Existing CSV and JSON downloads still work; keyboard download and accessibility checks pass on desktop and mobile
- [ ] The rebuilt Compose API generates both files against PostgreSQL using packaged fonts, without external network requests

**Verification:**

- [ ] `docker compose up --build -d`
- [ ] `pnpm --filter @monvra/web exec playwright test e2e/reporting.spec.ts e2e/report-downloads.spec.ts`
- [ ] `curl -sS http://127.0.0.1:8787/health`

**Dependencies:** Task 6

**Files likely touched:**

- `apps/web/e2e/report-downloads.spec.ts`
- `apps/web/e2e/reporting.spec.ts`
- `apps/api/Dockerfile`, only if packaging needs a change

**Estimated scope:** Medium: 2–3 files

## Task 8: Update documentation and security and privacy records

**Description:** Document the new downloads and their privacy behaviour. Leave the final E4 checklist update until the review in Task 9.

**Acceptance criteria:**

- [ ] README and CHANGELOG describe PDF and XLSX downloads and the corrected workspace and filter behaviour of all four controls
- [ ] Security model and privacy draft state that files are generated locally, not stored, restricted to workspace members, and excluded from routine logs
- [ ] Documentation states that hardening remains next and PDF statement import remains unavailable
- [ ] The reporting spec references the new module

**Verification:**

- [ ] `pnpm format:check`
- [ ] Search current documentation for outdated statements that PDF and XLSX report downloads are unavailable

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

- [ ] Each success criterion has recorded verification evidence, and any review findings are fixed and retested
- [ ] All quality gates pass
- [ ] E4 records PDF and XLSX downloads only after every criterion passes
- [ ] The app remains undeployed, and circle onboarding remains blocked until legal review

**Verification:**

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm format:check`
- [ ] `pnpm test:e2e`

**Dependencies:** Task 8

**Files likely touched:**

- `docs/FEATURE-CHECKLIST.md`
- `tasks/plan.md`
- `tasks/todo.md`

**Estimated scope:** Medium: 3 files, plus any fixes required by review

## Checkpoint: Complete

- [ ] Spec success criteria 1–13 are met
- [ ] Lint, typecheck, unit tests, build, format check, and e2e tests pass
- [ ] E4 records PDF and XLSX only after verification
- [ ] Ready for review
