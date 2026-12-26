# Implementation Plan: report-downloads — V1

Status: approved
Approved: 2026-12-26

Source spec: `spec/SPEC-report-downloads.md`

## Overview

Add PDF and XLSX downloads of the filtered overview report. The Node API generates both files in memory from the existing report query. All four Reports download controls will use the selected workspace and the last successfully applied filters. No migration is needed. Work stays on `develop`, undeployed, at zero recurring cost.

## Architecture Decisions

- Verify the highest-risk dependencies first: PDFKit `0.21.0`, Inter, Noto Sans Sinhala, and Noto Sans Tamil. Check licences, transitive dependencies, security audit results, Node 22 compatibility, and rendering of mixed Latin, Sinhala, and Tamil names before building the feature. Stop and ask if a check fails.
- Add the PDF library and font packages to `@monvra/api`, because the API Docker image does not copy the web app. Resolve fonts from installed packages and retain their licence notices. Load PDF and XLSX generators only when a download is requested, following the existing ExcelJS loading pattern, so the shared app and Worker entry do not load them at startup.
- Reuse `buildOverviewReport`. Build one labelled download model containing the workspace, currency exponents, timezone, generation time, and resolved account, category, and tag names. Both generators consume this model. All name lookups are parameterised and scoped to the authorised workspace.
- Add `GET /api/reports/download.pdf` and `GET /api/reports/download.xlsx` behind the existing read-only reporting gate. Validate calendar dates and the 3,660-day limit before building the report. Add matching unauthenticated fallback routes in `apps/api/src/app.ts`.
- Generate attachments with date-based filenames and `Cache-Control: no-store`. Return a clear error for unsupported PDF characters, directing the user to XLSX. Log only format, outcome, and duration; never log names, figures, or file contents. Add no audit records.
- Format money from integer minor units using each currency's exponent. XLSX contains five sheets and exact minor-unit columns. PDF uses A4 pages, a labelled category chart, wrapped text, and repeated table headers.
- Replace the four Reports download controls with buttons that use workspace-aware `fetch`. Store the filters and workspace of each successfully loaded overview. Use request sequencing so an older overview response cannot replace a newer one. Capture the workspace for each download and discard responses after the panel unmounts or the workspace changes.
- Check download responses before saving a Blob. Show server errors, allow retry, and release object URLs. Keep existing CSV and JSON API responses unchanged.
- Verify PDF text and appearance with existing tools, such as Playwright and local macOS utilities, before considering any additional test dependency.

## Dependency Graph

```
dependency and font verification
        │
        ▼
shared labelled report model and currency formatting
        │
        ├── XLSX generator ──┐
        └── PDF generator ───┤
                             ▼
                 authorised download endpoints
                             │
                             ▼
                 Reports download controls
                             │
                             ▼
                 e2e, Docker, docs, spec review
```

## Task List

Detailed tasks are recorded in `tasks/todo.md`.

### Phase 1: Dependencies and shared data

- [x] Task 1: Verify and add the PDF library and fonts
- [x] Task 2: Build the shared labelled report model

### Checkpoint: Foundation

- [x] Dependency licences and audit results are recorded
- [x] A sample PDF renders Latin, Sinhala, and Tamil names correctly
- [x] Resolved labels stay within the authorised workspace

### Phase 2: Files and API

- [x] Task 3: Generate the five-sheet XLSX workbook
- [x] Task 4: Generate the multi-page PDF with a category chart
- [x] Task 5: Expose authorised PDF and XLSX download endpoints

### Checkpoint: API

- [x] Both files match the existing overview report, including empty reports and unconverted amounts
- [x] Viewers can download; unauthenticated users, unverified sessions, and non-members cannot
- [x] Downloads write no journal and change no balance

### Phase 3: UI

- [x] Task 6: Add workspace-aware downloads for all four formats on Reports

### Checkpoint: Surfaces

- [x] All four controls use the selected workspace and applied filters
- [x] Loading, failure, retry, and workspace-switch cases are covered
- [x] Existing CSV and JSON file contents remain unchanged

### Phase 4: Verification and docs

- [x] Task 7: Add desktop and mobile e2e coverage and verify Docker downloads
- [x] Task 8: Update documentation and security and privacy records
- [ ] Task 9: Review report downloads against the spec

### Checkpoint: Complete

- [ ] Spec success criteria 1–13 are met
- [ ] Lint, typecheck, unit tests, build, format check, and e2e tests pass
- [ ] E4 records PDF and XLSX only after verification
- [ ] Ready for review

## Parallelization Opportunities

- Task 3 and Task 4 can proceed independently after Task 2 because they consume the same model.
- Task 5 follows both generators. Task 6 follows Task 5.
- Documentation follows the verified behaviour. Do not mark E4 complete before the final review.
- Implementation will proceed sequentially by default, with a failing test before each behaviour change.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A household download returns personal data | High | Use workspace-aware fetch for all four formats; test household viewer downloads and workspace switching |
| Downloaded filters differ from displayed filters | High | Save the filters associated with the last successful overview; ignore stale responses |
| A foreign filter identifier reveals another workspace's name | High | Resolve names only within the authorised workspace and use a generic unavailable label |
| Sinhala or Tamil text renders incorrectly | High | Verify mixed-script rendering in Task 1; fail clearly for unsupported characters |
| XLSX loses precision or interprets a name as a formula | High | Preserve exact minor units, handle Excel's 15-digit precision, and write names as text |
| PDF content is clipped or overlaps | Medium | Wrap long names, repeat table headers, and visually inspect single-page and multi-page PDFs |
| Long date ranges consume excessive memory | Medium | Reject ranges over 3,660 days before generating the report; test a long permitted range |
| Docker image lacks fonts or PDFKit runtime data | Medium | Install font packages in the API and generate both files through the rebuilt Compose API |
| Existing ExcelJS release has dependency vulnerabilities | Medium | Audit during Task 1 and stop for a decision if a relevant vulnerability is found |
| Financial data remains in caches or logs | High | Use `no-store`, release object URLs, and test that logs contain no report contents |

## Open Questions

None blocking.
