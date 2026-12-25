# Implementation Plan: recurrence-detect — V1

Source spec: `spec/SPEC-recurrence-detect.md`

## Overview

Add user-approved detection of recurring bills from posted history. The user runs detection on Planning, reviews candidates, dismisses a candidate, or accepts one so Monvra creates an ordinary bill through the existing planning path. Detection writes no journal and creates no bill. Past matching posts stay unlinked. Existing manual bill create, occurrence link and skip, cash-flow, reminders, and full safe-to-spend stay unchanged. Dogfood on local/Docker PostgreSQL. Do not add income detection, amount bands, auto-scan, auto-link, unused-subscription claims, sample suggestions, floating-point money, or a detection library.

## Architecture Decisions

These follow the approved recurrence-detect spec, the planning and intelligence contracts, household workspace access, ADR-003, and ADR-004.

- Domain owns grouping, cadence windows, candidate identity, existing-bill omission, and dismissal matching. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Expense posts group by linked merchant when present, otherwise by normalised payee. An expense with no merchant and an empty payee is skipped. Transfer and card-payment posts collapse to one history row per `transferId`, then group by source financial account id, destination financial account id, currency, and exact amount.
- A candidate requires the most recent run of at least 3 matching posts, the same exact integer amount, and exactly one cadence. Weekly intervals are 5 to 9 days. A monthly successor must fall within 3 days of `nextDueDate` for monthly. A yearly successor must fall within 7 days of `nextDueDate` for yearly. A missed period, a varying amount, or an ambiguous cadence fails closed.
- Income, refunds, opening balances, and reversed rows stay out. Split expenses use the transaction amount, currency, date, payee, and merchant. Excluded-from-budget posts remain eligible.
- Detection is on demand. Additive routes: `GET /api/planning/recurrence`, `POST /api/planning/recurrence/accept`, and `POST /api/planning/recurrence/dismiss`. Existing planning bill, occurrence, goal, loan, cash-flow, reminder, and safe-to-spend routes stay on their current paths.
- GET recomputes candidates from current posted history, merchant links, non-archived bills, and stored dismissals. Candidates are not stored as bills. Accept and dismiss send the candidate identity returned by GET. The server recomputes and fails closed if that candidate is gone.
- Accept creates a bill through the existing planning create path, including occurrence generation. Name comes from the merchant display name, the payee, or the transfer or card-payment account pair. Next due is `nextDueDate` from the last matching posted date. Category and source account are filled only when every matching expense in the run shares them. Envelope stays unset. Past posts stay unlinked.
- Dismiss stores workspace id, actor user id, group key, amount minor units, currency, cadence, and sorted evidence transaction ids. The same evidence set stays hidden. A later change to that set can surface the candidate again.
- A group that already matches a non-archived bill with the same cadence, expected amount, currency, and name is omitted.
- Detection reuses enrolled-session and workspace gates. A viewer can GET candidates. Accept and dismiss require a write role. A missing workspace header uses the personal workspace.
- Dismissal SQL exists for PostgreSQL and D1 if a new table is required. No sample rows are inserted. Account export includes dismissals. Password-confirmed deletion removes them. Household deletion includes the dismissal table.
- Money stays integer minor units. Detection does not convert currencies. Logs never contain payees, merchant names, bill names, notes, balances, or matching payloads.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Later modules stay later.

## Dependency Graph

```
posted history grouping and cadence windows
        │
        ├── existing-bill omission
        └── dismissal matching
                │
                ▼
        dismissal tables, if required
                │
                ├── GET detect without writing books
                ├── accept through planning bill create
                ├── persist dismiss
                ├── auth, workspace, and viewer gates
                └── Planning UI: run, accept, dismiss
                        │
                        ▼
                e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain

- [x] Task 1: Group posted history and detect cadence candidates
- [x] Task 2: Omit existing bills and match stored dismissals

### Checkpoint: Domain

- [x] Three exact monthly LKR posts become a candidate
- [x] Two posts, a varying amount, a missed period, or an ambiguous cadence do not
- [x] A stored dismissal hides the same evidence set
- [x] Domain detection helpers stay free of host imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and API

- [x] Task 3: Add dismissal tables if required
- [x] Task 4: Detect candidates without writing books
- [x] Task 5: Accept a candidate through planning bill create and persist dismiss
- [x] Task 6: Keep detection behind session, workspace, and write-role gates

### Checkpoint: API

- [x] Detection does not change a derived balance or bill count
- [x] Accept creates a bill and leaves past posts unlinked
- [x] Dismiss persists for the same evidence set
- [x] Unauthenticated detection returns 401

### Phase 3: UI

- [x] Task 7: Offer on-demand detection, accept, and dismiss on Planning

### Checkpoint: Surfaces

- [x] Manual bill create still works
- [x] Keyboard can run detection and accept
- [x] Empty books stay empty until the user posts, imports, migrates, or accepts a real suggestion

### Phase 4: Verification and docs

- [x] Task 8: Add recurrence-detect e2e coverage
- [x] Task 9: Update detection docs, security model, privacy draft, and checklist
- [x] Task 10: Review recurrence-detect against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–14 are met
- [x] No income detection, amount bands, auto-scan, auto-link, unused-subscription claims, sample suggestions, floating-point money, or detection library was added
- [x] Ready for review

## Parallelization Opportunities

- Task 2 depends on Task 1.
- Task 3 depends on Tasks 1 and 2. Task 4 depends on Task 3. Task 5 depends on Task 4. Task 6 can land with Task 4 if the existing planning gates stay in place.
- Task 7 depends on Task 4.
- Do not parallelize planning bill create and accept in `apps/api/src/planning.ts`.
- Do not parallelize dismissal registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Detection creates a bill or writes a journal | High | GET and dismiss write no bill; accept is a separate write through existing bill create; tests assert bill count and balances after GET |
| Past posts are auto-linked on accept | High | Accept leaves occurrences unpaid; tests assert matching posts stay unlinked |
| A varying utility amount is treated as a match | High | Exact integer amount is required; unit tests reject a changed amount |
| A transfer is counted twice because it has two ledger rows | High | Collapse by `transferId` before grouping |
| A viewer accepts or dismisses in a household | High | Accept and dismiss use the existing write-role gate |
| Existing manual bill create breaks after detection routes land | Medium | Planning bill tests keep their current request shapes |
| Dismissals or payees leak into routine logs | Medium | Audit accept and dismiss with ids only; log-redaction tests cover payee and bill name |
| An ambiguous weekly-or-monthly pair is guessed | Medium | A pair that fits more than one cadence fails closed |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: domain detects from already-loaded history rows, the API loads posts and merchant links, detection uses additive planning routes, accept reuses existing bill create, dismissals persist, transfers collapse by `transferId`, and existing planning routes stay unchanged. Correct a route, grouping, or collapse rule now if it is wrong.
