# Spec: household — V1

Status: approved  
Approved: 2026-12-25  
Module: `household`  
Depends on: `identity`, `ledger`, `budgeting`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns workspaces, household memberships, roles, invitations, ownership transfer, member removal, household deletion, workspace switching, and transaction comments. Ledger posting rules, journal immutability, budgets, goals, imports, reports, FX rates, identity sessions, and API keys stay in their own modules. Creating a household, inviting a member, accepting an invite, changing a role, transferring ownership, removing a member, deleting a household, or adding a comment writes no journal and changes no derived balance.
2. Every enrolled user has one private personal workspace. Current books, budgets, planning records, investments, businesses, intelligence records, imports, and reports stay in that personal workspace after this module ships. Creating a household creates a new empty shared workspace. Personal accounts, transactions, and balances are not copied or moved into the household.
3. Financial records keep their acting `userId` as the actor who created or posted them. Workspace-owned records gain a `workspaceId`. Existing rows backfill to the owner's personal workspace. Posted amounts, currencies, dates, journals, and FX snapshots stay unchanged. Queries that previously filtered only by the signed-in user id now filter by the selected workspace and membership. UI hiding is not access control.
4. Once a workspace is selected, the existing enrolled surfaces for ledger, import-export, budgeting, planning, investments, business, intelligence, and reporting operate on that workspace according to role. FX rates and identity preferences stay personal to the signed-in user. A household posting uses the acting user's FX rates and stores the journal snapshot as today. A missing rate still fails closed.
5. Roles are `owner`, `administrator`, `editor`, and `viewer`. A viewer can read workspace records, reports, and comments. An editor can create and change workspace financial records and add comments. An administrator can invite members, change roles other than owner, and remove members other than the owner. Only the owner can transfer ownership or delete the household. The new owner must already be a member. The previous owner becomes an administrator. A workspace has exactly one owner.
6. An invitation stores the invitee email, role, expiry, hashed accept token, and acceptance state. Default expiry is 7 days. The invitee accepts while signed in with an enrolled session whose email matches the invitation. Email delivery stays CONDITIONAL until a sending domain is authorised. The inviter can copy the accept token once. The UI never claims that an invite email was delivered. An expired, revoked, or already accepted invitation cannot be reused.
7. A user may belong to more than one household and still keep a private personal workspace. Selecting a workspace is explicit. Empty household books stay empty. This module inserts no sample household, sample members, sample comments, or sample transactions.
8. Removing a member or leaving a household does not delete that member's personal workspace or another member's private records. Deleting a household deletes that household's workspace records and comments. It leaves every member's personal workspace intact. Password-confirmed account deletion is refused while the user is the owner of a household that still has other members. The owner must transfer ownership or delete that household first. After a user who is not such an owner deletes their account, their personal workspace is removed, their household memberships end, and household records they posted stay in the household with the actor retained or marked as a former member.
9. Transaction comments belong to a workspace transaction. Members of that workspace can read comments according to role. Editors, administrators, and the owner can add a comment. Viewers cannot add comments. Comment bodies are household data. Routine logs do not contain comment bodies, household names, invitee emails, invite tokens, payees, notes, or balances.
10. Concurrent household writes use a stored revision. A write that carries a stale revision is rejected and the current record is returned so the user can resolve the conflict. This module does not claim conflict-free multi-device or multi-member collaboration.
11. The signed-in shell can open Household. Developer-platform stays unopened. Generative answers stay unavailable. E1 can be marked present only after the success criteria pass. Invite mail stays CONDITIONAL.
12. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, create a Resend account, or send mail. Work stays on `develop`. `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0. Household endpoints require an enrolled TOTP session. Unauthenticated household routes stub 401. Account export includes the user's personal records, household memberships, and household records that user is allowed to read.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a private set of books and an optional empty household that a second enrolled person can join, with server-side roles, so shared spending, shared budgets, shared goals, comments, and reports stay behind membership checks.

The user of this module is the product owner, running Monvra locally first. Circle onboarding stays blocked until legal review. Success means the owner can keep personal books unchanged, create an empty household, invite a second enrolled user without claiming email delivery, have that user accept and see the household according to role, post a household LKR expense as an editor, read the same posted figures as a viewer, see a viewer refused on a write, add a comment, switch back to personal books, export the allowed records, and still see developer-platform unavailable. No sample household appears.

## Tech Stack

Accepted from research, identity, ledger, ADR-003, ADR-004, and ADR-005. No new hosted collaboration service.

- Domain: host-independent workspace membership, role checks, invitation expiry, and stale-revision conflict rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger and later modules
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path. Explicit Monvra migrations add household tables, `workspaceId` backfill, and indexes. No sample rows
- UI: existing React, Vite, Tailwind, and design-system primitives, with an accessible household surface and workspace switcher
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No paid email, paid auth SaaS, or mandatory custom domain. Application dependencies must remain compatible with `AGPL-3.0-or-later`.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, and reporting commands remain. This module adds no separate package manager.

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
packages/domain/src/                 → membership, roles, invitation expiry, stale-revision conflicts
packages/infra-db/migrations/        → household, membership, invitation, comment tables; workspaceId backfill
apps/api/src/                        → household routes and workspace-scoped checks on existing financial routes
apps/web/src/                        → household surface, invites, roles, comments, workspace switcher
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `workspace`: id, kind (`personal` \| `household`), name, owner user id, created at
- `workspace_membership`: workspace id, user id, role, revision, created at
- `workspace_invitation`: workspace id, invitee email, role, token hash, expires at, accepted at, revoked at, invited by
- `transaction_comment`: workspace id, transaction id, author user id, body, created at
- existing financial tables keep `userId` as actor and gain `workspaceId`

A household balance is derived from that household's posted postings. A personal balance stays derived from the personal workspace.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type WorkspaceRole = 'owner' | 'administrator' | 'editor' | 'viewer';

export function canWriteWorkspaceRecords(role: WorkspaceRole): boolean {
  // viewer can read; editor, administrator, and owner can write
}

export function invitationIsAcceptable(input: {
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  now: string;
}): boolean {
  // expired, accepted, or revoked invitations stay closed
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Do not persist `Number` floats.
- Creating a household, inviting, accepting, commenting, or switching workspace writes no journal.
- Filter every financial and household query by selected workspace and membership.
- Honour role checks on the server. A viewer write returns 403.
- Fail closed when the invitee email does not match, the invitation has expired, or a write carries a stale revision.
- Never log comment bodies, household names, invitee emails, invite tokens, payees, notes, or balances.
- Developer-platform stays unavailable after household ships.

## Testing Strategy

- Unit: viewer cannot write; editor can write records; administrator cannot transfer ownership; expired, revoked, or accepted invitations cannot be reused; a stale revision is rejected; domain household boundary
- API/integration: unauthenticated household requests return 401; signed-in without TOTP returns 403; creating a household leaves the owner's personal balances unchanged; a second enrolled user can accept a matching invitation; a viewer cannot post; an editor can post an LKR household expense; a non-member cannot read household books; personal books of one member stay hidden from another member; account deletion is refused while the user owns a household with other members
- Component: empty household state, invite form with copyable token and no delivery claim, role labels, comment form, workspace switcher, developer-platform still unavailable
- E2E: enrolled owner creates a household, a second enrolled user accepts, the editor posts an LKR expense, the household report or books show that expense, a viewer cannot post, personal books stay separate, and developer-platform remains unavailable; keyboard can switch workspace; axe or equivalent runs on the household screen
- Accessibility: household forms and the workspace switcher are keyboard reachable; WCAG 2.2 AA remains the target
- Docker: Compose path can create a household and read membership against PostgreSQL
- Fixtures: synthetic books only. No sample household in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units; keep original currencies; keep posted journals immutable; require an enrolled TOTP session; filter queries by workspace and membership; enforce roles on the server; keep personal books private; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: sending invite mail; buying a domain; creating a Resend account; deploying; adding a dependency whose licence is unclear; copying or moving personal books into a household; introducing API keys; claiming circle onboarding before legal review
- Never: treat UI hiding as access control; let a viewer write household records; invent an FX rate or missing balance; claim invite email delivery; delete another member's private records when removing a member or deleting a household; show fake financial data; mix sample households into a real workspace; implement API keys in this module; claim conflict-free household sync

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user keeps a private personal workspace. Creating a household creates an empty shared workspace and leaves the owner's personal balances unchanged.
3. An owner or administrator can invite a role with a 7-day expiry. The inviter can copy the accept token once. The UI does not claim email delivery. The matching enrolled invitee can accept. An expired, revoked, or already accepted invitation is refused.
4. Viewer, editor, administrator, and owner permissions are enforced on the server. A viewer can read household books, reports, and comments and cannot post, import, allocate, or comment. An editor can post a household LKR expense. Only the owner can transfer ownership or delete the household.
5. Existing ledger, import-export, budgeting, planning, investments, business, intelligence, and reporting reads and writes on a selected workspace use membership and role. One member cannot read another member's personal workspace. A household read or comment writes no journal by itself.
6. Members can add transaction comments in a household they belong to. A stale household write is rejected and the current record is shown for resolution.
7. Removing a member or deleting a household leaves other members' personal workspaces intact. Account deletion is refused while the user owns a household with other members.
8. Unauthenticated household requests fail closed. A password-only or otherwise unverified session cannot read household records.
9. The signed-in shell can open Household and switch workspaces. Developer-platform remains unavailable. Empty household books show an honest empty state. No fake balances or sample households appear.
10. Household tables and `workspaceId` backfill run on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun. Existing posted amounts, currencies, dates, and journal snapshots stay unchanged after backfill.
11. Security model, privacy draft, feature checklist, README, and CHANGELOG describe workspaces, invites without claimed email delivery, roles, comments, personal-book privacy, and remaining unavailable developer-platform. E1 can be marked present only after these criteria pass. Invite mail stays CONDITIONAL.
12. No mandatory paid service is added. New packages are AGPL-compatible. Routine logs do not contain comment bodies, household names, invitee emails, invite tokens, payees, notes, or balances. Account export includes memberships and household records the user is allowed to read.

## Out of Scope (Deferred)

- Invite, verification, and reset mail until a sending domain is authorised
- Copying or moving existing personal books into a household
- Combined net-worth dashboards and general asset tracking — excluded D1
- Versioned public REST API keys — `developer-platform`
- Generative household assistant answers
- Production Cloudflare deploy
- Circle onboarding before legal review
- Conflict-free offline household sync across devices
- Real-time presence, chat, or push notifications
- Sample or demo households

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: personal books stay private, a new household starts empty, existing financial surfaces become workspace-scoped by role, invites work without claimed email delivery, comments and roles are enforced on the server, stale writes fail closed, and developer-platform stays unavailable.
