# Implementation Plan: household — V1

Source spec: `spec/SPEC-household.md`

## Overview

Add private personal workspaces and optional empty households on top of identity, ledger, and budgeting. An enrolled owner can invite a second enrolled user with a copyable token, assign viewer, editor, administrator, or owner roles, switch workspaces, comment on household transactions, and keep personal books hidden from other members. Existing ledger, import-export, budgeting, planning, investments, business, intelligence, and reporting surfaces operate on the selected workspace according to role. Creating a household, inviting, accepting, commenting, or switching workspace writes no journal and changes no derived balance. Dogfood on local/Docker PostgreSQL. Do not send invite mail, copy personal books into a household, add API keys, claim conflict-free sync, or insert sample households.

## Architecture Decisions

These follow the approved household spec, the data model, ADR-003, ADR-004, and ADR-005.

- Domain owns role checks, invitation expiry, and stale-revision rejection. `packages/domain` stays free of Cloudflare, D1, R2, Hono, React, and Better Auth.
- Every enrolled user has one private personal workspace. Existing financial rows keep `userId` as the actor and gain `workspaceId`. Existing rows backfill to the owner's personal workspace. Posted amounts, currencies, dates, journals, and FX snapshots stay unchanged.
- Creating a household creates a new empty shared workspace. Personal accounts, transactions, and balances are not copied or moved.
- The selected workspace is sent as `X-Monvra-Workspace`. A missing header uses the signed-in user's personal workspace so existing personal-book tests keep working. A workspace the user does not belong to returns 403. UI hiding is not access control.
- Once a workspace is selected, ledger, import-export, budgeting, planning, investments, business, intelligence, and reporting queries filter by that workspace and membership. FX rates and identity preferences stay personal. A household posting uses the acting user's FX rates and stores the journal snapshot as today. A missing rate still fails closed.
- Roles are `owner`, `administrator`, `editor`, and `viewer`. A viewer can read workspace records, reports, and comments. An editor can write financial records and add comments. An administrator can invite, change roles other than owner, and remove members other than the owner. Only the owner can transfer ownership or delete the household. The new owner must already be a member. The previous owner becomes an administrator.
- Invitations store invitee email, role, expiry, hashed accept token, and acceptance state. Default expiry is 7 days. The invitee accepts while signed in with an enrolled session whose email matches. The inviter can copy the plaintext token once. The UI never claims that invite mail was delivered. Email delivery stays CONDITIONAL.
- Transaction comments belong to a workspace transaction. Viewers can read comments. Editors, administrators, and the owner can add a comment. Comment bodies stay out of routine logs.
- Concurrent household writes carry a stored revision. A stale write returns 409 and the current record. Posted journals stay immutable. Comments are append-only.
- Removing a member or deleting a household leaves every member's personal workspace intact. Password-confirmed account deletion is refused while the user owns a household that still has other members.
- Household endpoints reuse `requireEnrolledSession`. Unauthenticated requests return 401; unverified TOTP returns 403. When auth is not configured, every household route still stubs 401 rather than 404.
- The signed-in shell opens Household and a workspace switcher. Developer-platform stays unopened. Generative answers stay unavailable.
- Routine logs redact comment bodies, household names, invitee emails, invite tokens, payees, notes, and balances. Extend the existing log redaction keys for those fields.
- Existing e2e and shell tests that currently assert `Household — unavailable` change to the open Household surface. Developer-platform stays unopened.
- Account export includes personal records, memberships, and household records the user is allowed to read.
- Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0.

## Dependency Graph

```
role, invitation, and revision rules
        │
        ▼
household schema and personal-workspace backfill
        │
        ├── create household, invite, accept
        ├── roles, transfer, remove, delete
        ├── comments and stale writes
        └── stubs, redaction, export, deletion refusal
                │
                ▼
        workspace-scoped ledger, import, budget, planning,
        investments, business, intelligence, and reporting
                │
                ├── Household UI, switcher, invites, comments
                └── e2e, docs, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Domain

- [x] Task 1: Enforce workspace role permissions
- [x] Task 2: Close unusable invitations
- [x] Task 3: Reject stale household revisions

### Checkpoint: Domain

- [x] Viewer cannot write; editor can write; administrator cannot transfer ownership
- [x] Expired, revoked, or accepted invitations cannot be reused
- [x] A stale revision is rejected
- [x] Domain household stays free of host imports
- [x] Review with human before HTTP and UI work

### Phase 2: Schema and household API

- [x] Task 4: Add household schema and backfill personal workspaces
- [x] Task 5: Create personal workspaces and empty households
- [x] Task 6: Invite members and accept matching invitations
- [x] Task 7: Transfer ownership, change roles, remove members, and delete a household
- [x] Task 8: Add transaction comments and reject stale writes
- [x] Task 9: Fail closed unauthenticated household routes and redact household logs
- [x] Task 10: Export allowed household records and refuse unsafe account deletion

### Checkpoint: Membership

- [x] Creating a household leaves the owner's personal balances unchanged
- [x] A matching enrolled invitee can accept; an expired invitation is refused
- [x] Account deletion is refused while the user owns a household with other members
- [x] Unauthenticated household requests return 401

### Phase 3: Workspace-scoped financial surfaces

- [x] Task 11: Scope ledger reads and writes to the selected workspace
- [x] Task 12: Scope import-export to the selected workspace
- [x] Task 13: Scope budgeting to the selected workspace
- [x] Task 14: Scope planning to the selected workspace
- [x] Task 15: Scope investments to the selected workspace
- [x] Task 16: Scope business to the selected workspace
- [x] Task 17: Scope intelligence to the selected workspace
- [x] Task 18: Scope reporting to the selected workspace

### Checkpoint: Isolation

- [x] An editor can post a household LKR expense; a viewer cannot post
- [x] One member cannot read another member's personal workspace
- [x] Existing personal-book tests still pass without a workspace header

### Phase 4: UI

- [x] Task 19: Open Household with create, empty state, and workspace switcher
- [x] Task 20: Show invites, roles, comments, and viewer restrictions

### Checkpoint: Surfaces

- [x] Empty household books show an honest empty state
- [x] Invite UI copies a token and does not claim email delivery
- [x] Developer-platform remains unavailable

### Phase 5: Verification and docs

- [x] Task 21: Add household e2e coverage and keep developer-platform unopened
- [x] Task 22: Update household docs, security model, privacy draft, and checklist
- [x] Task 23: Review household against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–12 are met
- [x] No invite mail, copied personal books, API keys, sample household, or paid service was added
- [x] Ready for review

## Parallelization Opportunities

- Tasks 2 and 3 can proceed after Task 1 if they do not share one source file.
- Task 4 depends on Tasks 1 through 3. Task 5 depends on Task 4. Task 6 depends on Task 5. Task 7 depends on Task 5. Task 8 depends on Tasks 5 and 11 because comments attach to workspace transactions. Task 9 can land with Task 5 if stubs and redaction stay in the same files as the first routes. Task 10 depends on Tasks 5 and 7.
- Tasks 11 through 18 depend on Task 5's workspace gate. They touch different module files and can proceed in parallel after Task 11 if `apps/api/src/app.ts` route mounting stays serial. Task 8 can wait until Task 11 exists.
- Task 19 depends on Task 5. Task 20 depends on Tasks 6, 7, 8, and 19.
- Do not parallelize route-mount changes in `apps/api/src/app.ts`.
- Do not parallelize migration registration in `packages/infra-db/src/migrate.ts`.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Creating a household copies or changes personal balances | High | API tests read personal balances before and after household create |
| A query still filters only by user id and leaks or hides household books | High | Isolation tests use two enrolled users and a missing workspace header |
| A viewer write succeeds because the UI hid a button | High | API tests post as a viewer and expect 403 |
| Backfill rewrites posted amounts or journal snapshots | High | Migration tests compare posted amounts, dates, and snapshots before and after |
| Invite token is stored in plaintext or logged | High | Persist only the token hash; redaction tests cover invite tokens |
| Account deletion removes a household that still has other members | High | Deletion tests refuse while the owner still has other members |
| Existing personal-book tests break after workspace scoping | Medium | Missing `X-Monvra-Workspace` defaults to the personal workspace |
| Unauthenticated household routes return 404 | Medium | Unauthenticated stubs return 401 for every household path |
| Existing e2e still expect Household unavailable after the shell opens Household | Medium | Task 21 updates those assertions and keeps developer-platform unopened |
| Routine logs include comment bodies, household names, or invitee emails | Medium | Log redaction tests cover those keys |

## Open Questions

None blocking if these plan assumptions are accepted with the spec: personal books stay private, a new household starts empty, `X-Monvra-Workspace` selects the workspace and a missing header uses the personal workspace, existing financial surfaces become workspace-scoped by role, invites work without claimed email delivery, comments and roles are enforced on the server, stale writes fail closed, and developer-platform stays unavailable. Correct a workspace-selection, invite, or isolation rule now if it is wrong.
