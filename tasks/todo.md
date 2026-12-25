# Tasks: household — V1

Source spec: `spec/SPEC-household.md`  
Plan: `tasks/plan.md`

## Task 1: Enforce workspace role permissions

**Description:** Put host-independent role checks in the domain package. A viewer can read. An editor, administrator, or owner can write financial records. An administrator can manage members other than the owner. Only the owner can transfer ownership or delete the household.

**Acceptance criteria:**

- [x] A viewer can read and cannot write workspace records
- [x] An editor can write records and cannot transfer ownership
- [x] `packages/domain` still has no host imports

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: role helpers write no journal

**Dependencies:** None

**Files likely touched:**

- `packages/domain/src/workspace-role.ts`
- `packages/domain/src/workspace-role.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 2: Close unusable invitations

**Description:** Treat an invitation as acceptable only when it is unexpired, unaccepted, and unrevoked. Default expiry is 7 days.

**Acceptance criteria:**

- [x] An unexpired, unaccepted, unrevoked invitation is acceptable
- [x] An expired, revoked, or already accepted invitation is refused
- [x] Default expiry is 7 days from creation

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: invitation helpers write no journal

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/workspace-invitation.ts`
- `packages/domain/src/workspace-invitation.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Task 3: Reject stale household revisions

**Description:** Reject a household write whose revision does not match the stored revision. The current record stays available for resolution.

**Acceptance criteria:**

- [x] A matching revision is accepted
- [x] A stale revision is rejected
- [x] Posted journals stay outside this revision check

**Verification:**

- [x] `pnpm --filter @monvra/domain test`
- [x] Manual check: revision helpers write no journal

**Dependencies:** Task 1

**Files likely touched:**

- `packages/domain/src/workspace-revision.ts`
- `packages/domain/src/workspace-revision.test.ts`
- `packages/domain/src/index.ts`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Domain

- [x] Viewer cannot write; editor can write; administrator cannot transfer ownership
- [x] Expired, revoked, or accepted invitations cannot be reused
- [x] A stale revision is rejected
- [x] Domain household stays free of host imports
- [x] Review with human before HTTP and UI work

## Task 4: Add household schema and backfill personal workspaces

**Description:** Add PostgreSQL and D1 migrations for workspaces, memberships, invitations, comments, and `workspaceId` on existing financial tables. Backfill each existing user's rows to a personal workspace. Insert no sample households. Keep posted amounts, dates, and journal snapshots unchanged.

**Acceptance criteria:**

- [x] Household tables exist on PostgreSQL, and matching D1 SQL exists
- [x] Existing financial rows backfill to the owner's personal workspace
- [x] Posted amounts, currencies, dates, and journal snapshots stay unchanged after backfill

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: migrations insert no sample household

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**

- `packages/infra-db/migrations/0013_household.postgres.sql`
- `packages/infra-db/migrations/0013_household.d1.sql`
- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 5: Create personal workspaces and empty households

**Description:** Ensure every enrolled user has a personal workspace. Let an enrolled user list workspaces and create an empty household. Creating a household writes no journal and leaves personal balances unchanged. A missing workspace header uses the personal workspace.

**Acceptance criteria:**

- [x] Unauthenticated requests return 401; a signed-in session without TOTP returns 403
- [x] Creating a household creates an empty shared workspace and leaves the owner's personal balances unchanged
- [x] A missing `X-Monvra-Workspace` header uses the personal workspace

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: household create writes no journal

**Dependencies:** Task 4

**Files likely touched:**

- `apps/api/src/household.ts`
- `apps/api/src/app.household.test.ts`
- `apps/api/src/app.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Invite members and accept matching invitations

**Description:** Let an owner or administrator invite a role with a 7-day expiry. Return the accept token once and store only the hash. Let the matching enrolled invitee accept. Refuse expired, revoked, reused, or mismatched invitations. Do not claim email delivery.

**Acceptance criteria:**

- [x] An owner or administrator can invite a role and copy the accept token once
- [x] The matching enrolled invitee can accept; a mismatched email is refused
- [x] An expired, revoked, or already accepted invitation is refused

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: invite create writes no journal and does not send mail

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/household.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 7: Transfer ownership, change roles, remove members, and delete a household

**Description:** Enforce role changes, ownership transfer, member removal, leaving, and household deletion on the server. Removing a member or deleting a household leaves other members' personal workspaces intact.

**Acceptance criteria:**

- [x] Only the owner can transfer ownership or delete the household
- [x] An administrator can change roles other than owner and remove members other than the owner
- [x] Removing a member or deleting a household leaves other members' personal workspaces intact

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: membership changes write no journal

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/household.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 8: Add transaction comments and reject stale writes

**Description:** Let editors, administrators, and the owner add comments on a workspace transaction. Let viewers read comments. Reject a stale household write with 409 and the current record.

**Acceptance criteria:**

- [x] An editor can add a comment; a viewer can read comments and cannot add one
- [x] A non-member cannot read household comments
- [x] A stale household write returns 409 and the current record

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: adding a comment writes no journal

**Dependencies:** Task 5, Task 11

**Files likely touched:**

- `apps/api/src/household.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Small: 1-2 files

## Task 9: Fail closed unauthenticated household routes and redact household logs

**Description:** When auth is not configured, every household route stubs 401. Routine logs redact comment bodies, household names, invitee emails, and invite tokens as well as the existing sensitive fields.

**Acceptance criteria:**

- [x] Unauthenticated household requests return 401 rather than 404
- [x] Log redaction covers comment bodies, household names, invitee emails, and invite tokens
- [x] Routine logs do not contain payees, notes, balances, or invite tokens

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: household stubs match the reporting fail-closed pattern

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/log.ts`
- `apps/api/src/log.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 10: Export allowed household records and refuse unsafe account deletion

**Description:** Include memberships and household records the user is allowed to read in account export. Refuse password-confirmed deletion while the user owns a household that still has other members.

**Acceptance criteria:**

- [x] Account export includes memberships and readable household records without invite token hashes
- [x] Account deletion is refused while the user owns a household with other members
- [x] After a permitted deletion, other members' personal workspaces remain

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: export does not include another member's personal books

**Dependencies:** Task 5, Task 7

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/household.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Membership

- [x] Creating a household leaves the owner's personal balances unchanged
- [x] A matching enrolled invitee can accept; an expired invitation is refused
- [x] Account deletion is refused while the user owns a household with other members
- [x] Unauthenticated household requests return 401

## Task 11: Scope ledger reads and writes to the selected workspace

**Description:** Filter ledger accounts, categories, transactions, balances, and reconciliations by the selected workspace and membership. An editor can post a household LKR expense. A viewer cannot post. A non-member cannot read household books. Personal-book tests keep working without a workspace header.

**Acceptance criteria:**

- [x] An editor can post a household LKR expense, and a viewer write returns 403
- [x] A non-member cannot read household books, and one member cannot read another member's personal books
- [x] Existing personal ledger tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a household ledger read writes no journal

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/ledger.ts`
- `apps/api/src/app.ledger.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 12: Scope import-export to the selected workspace

**Description:** Scope import preview, commit, reverse, restore, and posted-transaction downloads to the selected workspace and role. A viewer cannot import.

**Acceptance criteria:**

- [x] An editor can import into the selected household workspace
- [x] A viewer cannot import, and a non-member cannot read household batches
- [x] Existing personal import tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: restore still requires an empty workspace of the selected books

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/import-export.ts`
- `apps/api/src/app.import.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 13: Scope budgeting to the selected workspace

**Description:** Scope budget periods, envelopes, allocations, tags, and watchlists to the selected workspace and role. A viewer cannot allocate.

**Acceptance criteria:**

- [x] Household budget figures follow household posted rows
- [x] A viewer cannot allocate, and a non-member cannot read household envelopes
- [x] Existing personal budget tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: household allocation still writes no journal

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/budgeting.ts`
- `apps/api/src/app.budget.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 14: Scope planning to the selected workspace

**Description:** Scope bills, goals, loans, cash-flow, reminders, and safe-to-spend to the selected workspace and role. Shared goals live in the selected workspace.

**Acceptance criteria:**

- [x] Household goals and bills belong to the selected household workspace
- [x] A viewer cannot create a goal, and a non-member cannot read household planning records
- [x] Existing personal planning tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: household planning writes still leave posted balances unchanged unless a payment is linked

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/planning.ts`
- `apps/api/src/app.planning.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 15: Scope investments to the selected workspace

**Description:** Scope portfolios, securities, prices, lots, and trades to the selected workspace and role.

**Acceptance criteria:**

- [x] Household investment records belong to the selected household workspace
- [x] A viewer cannot record a trade, and a non-member cannot read household portfolios
- [x] Existing personal investment tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: recording a household price still writes no journal

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/investments.ts`
- `apps/api/src/app.investments.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 16: Scope business to the selected workspace

**Description:** Scope businesses, clients, invoices, mileage, and tax tables to the selected workspace and role.

**Acceptance criteria:**

- [x] Household business records belong to the selected household workspace
- [x] A viewer cannot create an invoice, and a non-member cannot read household businesses
- [x] Existing personal business tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: creating a household invoice still writes no journal

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/business.ts`
- `apps/api/src/app.business.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 17: Scope intelligence to the selected workspace

**Description:** Scope merchants, rules, suggestions, health score, insights, and the assistant to the selected workspace and role.

**Acceptance criteria:**

- [x] Household intelligence records belong to the selected household workspace
- [x] A viewer cannot accept a category suggestion, and a non-member cannot read household merchants
- [x] Existing personal intelligence tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: creating a household merchant still writes no journal

**Dependencies:** Task 11

**Files likely touched:**

- `apps/api/src/intelligence.ts`
- `apps/api/src/app.intelligence.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 18: Scope reporting to the selected workspace

**Description:** Scope report reads and CSV or JSON downloads to the selected workspace and membership. Combined household spending uses the household's posted figures.

**Acceptance criteria:**

- [x] A household report matches that household's posted books
- [x] A non-member cannot read household report figures, and a member still cannot read another member's personal report
- [x] Existing personal reporting tests still pass without `X-Monvra-Workspace`

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: a household report read writes no journal

**Dependencies:** Task 11, Task 13, Task 14, Task 15, Task 16

**Files likely touched:**

- `apps/api/src/reporting.ts`
- `apps/api/src/app.reporting.test.ts`
- `apps/api/src/app.household.test.ts`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: Isolation

- [x] An editor can post a household LKR expense; a viewer cannot post
- [x] One member cannot read another member's personal workspace
- [x] Existing personal-book tests still pass without a workspace header

## Task 19: Open Household with create, empty state, and workspace switcher

**Description:** Open Household in the signed-in shell. Let the user create an empty household and switch between personal and household workspaces. Existing financial surfaces follow the selected workspace. Developer-platform stays unavailable.

**Acceptance criteria:**

- [x] The signed-in shell can open Household and switch workspaces
- [x] Empty household books show an honest empty state
- [x] Developer-platform remains unavailable

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: no sample households appear

**Dependencies:** Task 5

**Files likely touched:**

- `apps/web/src/app/app.tsx`
- `apps/web/src/app/shell.test.tsx`
- `apps/web/src/components/household/household-panel.tsx`
- `apps/web/src/components/household/household-panel.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 20: Show invites, roles, comments, and viewer restrictions

**Description:** Let an owner or administrator invite a member, copy the accept token once, and manage roles. Let eligible members comment. Show viewer restrictions. Do not claim email delivery.

**Acceptance criteria:**

- [x] Invite UI copies a token once and does not claim email delivery
- [x] Role labels and comment controls match the signed-in member's role
- [x] A viewer sees household books without write controls

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: keyboard can switch workspace and open Household

**Dependencies:** Task 6, Task 7, Task 8, Task 19

**Files likely touched:**

- `apps/web/src/components/household/household-panel.tsx`
- `apps/web/src/components/household/household-panel.test.tsx`

**Estimated scope:** Small: 1-2 files

## Checkpoint: Surfaces

- [x] Empty household books show an honest empty state
- [x] Invite UI copies a token and does not claim email delivery
- [x] Developer-platform remains unavailable

## Task 21: Add household e2e coverage and keep developer-platform unopened

**Description:** Cover the enrolled household path in Playwright: owner creates a household, a second enrolled user accepts, an editor posts an LKR expense, household books or reports show that expense, a viewer cannot post, personal books stay separate, and developer-platform stays unopened. Update existing e2e and shell assertions that currently expect Household unavailable.

**Acceptance criteria:**

- [x] Two enrolled users can share a household LKR expense according to role
- [x] Personal books stay separate; a viewer cannot post; keyboard can switch workspace
- [x] axe or equivalent runs on the household screen; developer-platform remains unopened

**Verification:**

- [x] `pnpm test:e2e`
- [x] Manual check: mobile viewport still reaches Household

**Dependencies:** Task 11, Task 18, Task 19, Task 20

**Files likely touched:**

- `apps/web/e2e/household.spec.ts`
- `apps/web/src/app/shell.test.tsx`
- Existing e2e specs that assert `Household — unavailable`

**Estimated scope:** Medium: assertion updates plus household e2e

## Task 22: Update household docs, security model, privacy draft, and checklist

**Description:** Document workspaces, invites without claimed email delivery, roles, comments, personal-book privacy, and remaining unavailable developer-platform. Mark E1 present only after the criteria pass. Invite mail stays CONDITIONAL.

**Acceptance criteria:**

- [x] README, CHANGELOG, security model, and privacy draft describe household behaviour and remaining unavailable developer-platform
- [x] Feature checklist records E1 as household and notes that invite mail stays CONDITIONAL
- [x] Docs do not claim invite email delivery, copied personal books, API keys, production deploy, or sample households

**Verification:**

- [x] Manual check: docs do not claim invite mail, API keys, or production deploy
- [x] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 9, Task 21

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/security/PRIVACY-AND-COMPLIANCE.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 23: Review household against the spec

**Description:** Run the household success criteria and fix gaps without expanding into invite mail, copied personal books, API keys, sample households, conflict-free sync, or paid services.

**Acceptance criteria:**

- [x] Spec success criteria 1–12 pass
- [x] No invite mail, copied personal books, API keys, sample household, conflict-free sync claim, or paid service was added
- [x] No Cloudflare account, deploy, or paid service was created

**Verification:**

- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [x] `pnpm test:e2e`
- [x] Docker Compose household path
- [x] Manual check: `resources/` remains gitignored

**Dependencies:** Task 22

**Files likely touched:**

- Household files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [x] All acceptance criteria met
- [x] Spec success criteria met
- [x] Ready for review
