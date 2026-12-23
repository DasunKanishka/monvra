# Tasks: identity — V1

Source spec: `spec/SPEC-identity.md`  
Plan: `tasks/plan.md`

## Task 1: Add auth env, secret fail-closed, and same-origin `/api` proxy

**Description:** Require a Better Auth secret, keep example env files valueless, and proxy `/api` from Vite so auth cookies stay first-party on the web origin.

**Acceptance criteria:**

- [x] API startup fails closed when `BETTER_AUTH_SECRET` is missing or too short
- [x] `.env.example` lists new keys and still contains no values
- [x] Vite dev and preview proxy `/api` to the local API

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: `.env.example` has keys only
- [x] Manual check: `/api` is same-origin from the Vite server

**Dependencies:** None

**Files likely touched:**

- `apps/api/src/env.ts`
- `apps/api/src/env.test.ts`
- `.env.example`
- `apps/web/vite.config.ts`
- `docker-compose.yml`

**Estimated scope:** Medium: 3-5 files

## Task 2: Add identity migrations for PostgreSQL and D1

**Description:** Add explicit identity SQL for Better Auth core, two-factor, passkey, rate-limit, and preference storage. Keep the Monvra migration runner as the apply path.

**Acceptance criteria:**

- [x] PostgreSQL migrations create identity tables and no ledger tables
- [x] D1 migration SQL exists for the same identity schema
- [x] The migration runner applies identity migrations after foundation

**Verification:**

- [x] `pnpm --filter @monvra/infra-db test`
- [x] Manual check: migration SQL contains no journal or posting tables

**Dependencies:** Task 1

**Files likely touched:**

- `packages/infra-db/src/migrate.ts`
- `packages/infra-db/src/migrate.test.ts`
- `packages/infra-db/migrations/`
- `packages/infra-db/src/index.ts`

**Estimated scope:** Medium: 3-5 files

## Task 3: Mount Better Auth and make registration work against PostgreSQL

**Description:** Add Better Auth with email and password, disabled telemetry, and Hono mounting. Registration creates a user on the local/Docker PostgreSQL path.

**Acceptance criteria:**

- [x] `/api/auth/*` is handled by Better Auth
- [x] Registration accepts name, email, and password and stores a hashed credential
- [x] Auth logs do not contain passwords, cookies, or tokens

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: Better Auth licence is MIT and telemetry is off
- [x] Manual check: register request against local Postgres succeeds

**Dependencies:** Task 2

**Files likely touched:**

- `apps/api/package.json`
- `apps/api/src/auth.ts`
- `apps/api/src/app.ts`
- `apps/api/src/node.ts`
- `apps/api/src/app.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 4: Add the registration UI

**Description:** Add a registration screen using existing design-system controls. After registration, send the user into TOTP enrollment rather than the workspace.

**Acceptance criteria:**

- [x] A visitor can submit name, email, and password from the UI
- [x] Validation and API errors are shown without fake success
- [x] Successful registration does not open the financial workspace

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: registration form is keyboard-operable

**Dependencies:** Task 3

**Files likely touched:**

- `apps/web/src/components/auth/`
- `apps/web/src/app/app.tsx`
- `apps/web/src/app/shell.test.tsx`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: After Tasks 1-4

- [x] Missing `BETTER_AUTH_SECRET` fails closed
- [x] Identity migrations apply on PostgreSQL
- [x] A visitor can register on the local path
- [x] Review with human before login and TOTP work

## Task 5: Add login, logout, and session-cookie behaviour

**Description:** Complete password sign-in and sign-out at the API, with HTTP-only cookies and no workspace session until TOTP is satisfied.

**Acceptance criteria:**

- [x] Valid password sign-in for a TOTP-enrolled user starts a 2FA challenge, not a workspace session
- [x] Logout clears the session cookie
- [x] Session cookies are HTTP-only; production cookies are Secure

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: `localStorage` has no session token

**Dependencies:** Task 3

**Files likely touched:**

- `apps/api/src/auth.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- `apps/api/src/worker.ts`

**Estimated scope:** Medium: 3-5 files

## Task 6: Add login and logout UI and gate the shell

**Description:** Add login and logout to the web app. Signed-out users see auth screens. Signed-in users without completed TOTP cannot enter the workspace.

**Acceptance criteria:**

- [x] Login and logout work from the UI
- [x] Signed-out users cannot open the authenticated workspace
- [x] The shell still shows no fake balances, transactions, or charts

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: later modules remain unavailable after login

**Dependencies:** Task 4, Task 5

**Files likely touched:**

- `apps/web/src/components/auth/`
- `apps/web/src/app/app.tsx`
- `apps/web/e2e/shell.spec.ts`

**Estimated scope:** Medium: 3-5 files

## Task 7: Require TOTP enrollment and challenge before workspace access

**Description:** Enable the Better Auth two-factor plugin for TOTP and backup codes. Workspace access requires completed TOTP enrollment and a successful second factor.

**Acceptance criteria:**

- [x] New users must enroll TOTP before workspace access
- [x] Password-only sign-in does not create a usable workspace session
- [x] Repeated failed second-factor attempts trigger the documented lockout

**Verification:**

- [x] `pnpm --filter @monvra/api test`
- [x] Manual check: TOTP secrets are absent from logs

**Dependencies:** Task 5

**Files likely touched:**

- `apps/api/src/auth.ts`
- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- identity migrations if plugin tables were not already included

**Estimated scope:** Medium: 3-5 files

## Task 8: Add TOTP UI, local QR enrollment, and backup-code display

**Description:** Add enrollment and challenge screens. Render the TOTP QR locally. Show backup codes once and require the user to acknowledge storage.

**Acceptance criteria:**

- [x] Enrollment shows a local QR and verifies a TOTP code
- [x] Backup codes are shown to the user during enrollment
- [x] Challenge UI accepts TOTP and does not send the TOTP URI to a third party

**Verification:**

- [x] `pnpm --filter @monvra/web test`
- [x] Manual check: QR is rendered in the browser from the local URI

**Dependencies:** Task 6, Task 7

**Files likely touched:**

- `apps/web/src/components/auth/`
- `apps/web/src/app/app.tsx`
- `apps/web/package.json`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: After Tasks 5-8

- [ ] Password-only login cannot open the workspace
- [ ] TOTP or an unused backup code completes sign-in
- [ ] Signed-in shell still has no fake figures

## Task 9: Add backup-code recovery and honest email-limitation copy

**Description:** Let a user complete sign-in with an unused backup code. Recovery screens state that email reset is unavailable until a sending domain is authorised.

**Acceptance criteria:**

- [ ] An unused backup code completes the second factor and cannot be reused
- [ ] Recovery UI does not claim that email was sent
- [ ] Authenticated password change remains available

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] `pnpm --filter @monvra/web test`
- [ ] Manual check: recovery copy names the email limitation

**Dependencies:** Task 8

**Files likely touched:**

- `apps/web/src/components/auth/`
- `apps/api/src/app.test.ts`
- `apps/web/src/app/app.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 10: Add session list, session revoke, and password change

**Description:** Let a signed-in user list sessions, revoke another session, and change password with the current password.

**Acceptance criteria:**

- [ ] Session list shows active sessions without exposing tokens
- [ ] Revoking another session invalidates it
- [ ] Password change requires the current password and can revoke other sessions

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] `pnpm --filter @monvra/web test`

**Dependencies:** Task 8

**Files likely touched:**

- `apps/web/src/components/auth/`
- `apps/api/src/app.test.ts`
- `apps/web/src/app/app.tsx`

**Estimated scope:** Medium: 3-5 files

## Task 11: Add passkeys without skipping TOTP

**Description:** Add the Better Auth passkey plugin. Users can register a passkey from an authenticated session and start sign-in with it. TOTP is still required before workspace access.

**Acceptance criteria:**

- [ ] An authenticated user can add a passkey
- [ ] Passkey sign-in still requires TOTP before the workspace opens
- [ ] Passkey tables exist in Postgres and D1 migrations

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: passkey flow does not skip TOTP

**Dependencies:** Task 8

**Files likely touched:**

- `apps/api/src/auth.ts`
- `apps/api/package.json`
- `apps/web/src/components/auth/`
- identity migrations

**Estimated scope:** Medium: 3-5 files

## Task 12: Add profile, locale, timezone, and currency preferences

**Description:** Store and edit display name, locale, timezone, and primary currency. New users receive the documented defaults. Unauthenticated preference requests fail closed.

**Acceptance criteria:**

- [ ] New users default to International English, `Asia/Colombo`, and `LKR`
- [ ] The signed-in user can update those preferences
- [ ] Unauthenticated preference requests are rejected

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] `pnpm --filter @monvra/web test`
- [ ] Manual check: changing currency does not convert or invent amounts

**Dependencies:** Task 8

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- `apps/web/src/components/auth/`
- identity migrations

**Estimated scope:** Medium: 3-5 files

## Task 13: Add identity export, account deletion, and local operator recovery

**Description:** Export identity and preference data, delete the account after password confirmation, and document a local operator recovery path for the dogfood database.

**Acceptance criteria:**

- [ ] Export returns identity and preference data without secrets
- [ ] Account deletion requires the password and removes identity records
- [ ] Operator recovery is local, documented, and not a public unauthenticated HTTP reset

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] Manual check: operator path is documented and not exposed as a public reset endpoint

**Dependencies:** Task 10, Task 12

**Files likely touched:**

- `apps/api/src/app.ts`
- `apps/api/src/app.test.ts`
- `apps/web/src/components/auth/`
- `docs/deployment/DOCKER-DEPLOYMENT.md`

**Estimated scope:** Medium: 3-5 files

## Checkpoint: After Tasks 9-13

- [ ] Recovery works without outbound email
- [ ] Preferences persist with the documented defaults
- [ ] Export and deletion work for identity records only

## Task 14: Enforce rate limits, optional Turnstile, and no `/api` service-worker cache

**Description:** Keep Better Auth rate limiting on, enforce Turnstile only when keys exist, and stop the PWA worker from caching API or authenticated responses.

**Acceptance criteria:**

- [ ] Registration, login, and TOTP endpoints are rate-limited
- [ ] Turnstile is required when keys are configured and skipped only as a documented gap when they are absent
- [ ] The service worker does not cache `/api/*`

**Verification:**

- [ ] `pnpm --filter @monvra/api test`
- [ ] `pnpm --filter @monvra/web test`
- [ ] Manual check: no Cloudflare or Turnstile account was created

**Dependencies:** Task 7, Task 8

**Files likely touched:**

- `apps/api/src/auth.ts`
- `apps/web/vite.config.ts`
- `apps/web/src/components/auth/`
- `.env.example`

**Estimated scope:** Medium: 3-5 files

## Task 15: Update identity docs, security model, privacy draft, and checklist

**Description:** Update repository docs so they describe the identity behaviour and the email, Turnstile, and Workers CPU limitations.

**Acceptance criteria:**

- [ ] README, CHANGELOG, SECURITY, security model, and privacy draft match identity behaviour
- [ ] Feature checklist marks identity items implemented only where they work
- [ ] Docs still say legal review is required and cloud deploy is ask-first

**Verification:**

- [ ] Manual check: docs do not claim email delivery or production deploy
- [ ] Manual check: checklist still excludes bank aggregation and asset tracking

**Dependencies:** Task 13, Task 14

**Files likely touched:**

- `README.md`
- `CHANGELOG.md`
- `SECURITY.md`
- `docs/security/SECURITY-MODEL.md`
- `docs/FEATURE-CHECKLIST.md`

**Estimated scope:** Medium: 3-5 files

## Task 16: Review identity against the spec

**Description:** Run the identity success criteria and fix gaps without expanding into later modules.

**Acceptance criteria:**

- [ ] Spec success criteria 1–18 pass
- [ ] No FX, ledger, household, or fake dashboard was added
- [ ] No Cloudflare account, deploy, paid service, or claimed email delivery was created

**Verification:**

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- [ ] `pnpm test:e2e`
- [ ] Docker Compose register and sign-in path
- [ ] Manual check: `resources/` remains gitignored

**Dependencies:** Task 15

**Files likely touched:**

- Identity files only if a success criterion fails

**Estimated scope:** Medium: review plus small fixes

## Checkpoint: Complete

- [ ] All acceptance criteria met
- [ ] Spec success criteria met
- [ ] Ready for review
