# Implementation Plan: identity — V1

Source spec: `spec/SPEC-identity.md`

## Overview

Add real accounts to the foundation shell: registration, login, logout, HTTP-only sessions, mandatory TOTP, backup-code recovery, passkeys that still require TOTP, profile and preference settings, identity export and deletion, and honest unavailable states for later modules. Dogfood on local/Docker PostgreSQL. Do not deploy Cloudflare, send email, or invent financial data.

## Architecture Decisions

These follow the approved identity spec and ADR-005.

- Better Auth is the auth library. Mount it on the existing Hono app at `/api/auth/*`.
- Sessions use HTTP-only cookies. Tokens never go in `localStorage`.
- PostgreSQL is the working dogfood store. D1 SQL is written; cloud deploy stays unrun.
- Identity schema lands through Monvra migrations. Better Auth CLI migrate is not the production path.
- TOTP enrollment is mandatory before the workspace opens. Passkeys do not skip TOTP.
- Recovery does not claim email delivery. Authenticated password change, backup codes, and a local operator path cover dogfood.
- Turnstile is enforced only when keys exist. Rate limiting stays on either way.
- Password hashing stays Better Auth `scrypt`. Do not weaken it for Workers Free CPU.
- Preference defaults: International English, `Asia/Colombo`, `LKR`. Currency preference is not FX conversion.
- Work stays on `develop`. `master` stays protected.

## Dependency Graph

```
auth env + Vite /api proxy
        │
        ▼
identity migrations (Postgres + D1 SQL)
        │
        ▼
Better Auth mount + registration API
        │
        ├── registration UI
        │         │
        │         ▼
        │   login / logout / session cookie
        │         │
        │         ▼
        │   mandatory TOTP + backup codes
        │         │
        │         ├── session list / revoke + password change
        │         ├── passkeys with TOTP still required
        │         ├── preferences
        │         └── export / delete + operator recovery
        │
        └── rate limit, Turnstile-if-keyed, SW no-cache for /api
                  │
                  ▼
            docs, checklist, spec review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Auth plumbing and registration

- [x] Task 1: Add auth env, secret fail-closed, and same-origin `/api` proxy
- [x] Task 2: Add identity migrations for PostgreSQL and D1
- [x] Task 3: Mount Better Auth and make registration work against PostgreSQL
- [x] Task 4: Add the registration UI

### Checkpoint: Registration

- [x] Missing `BETTER_AUTH_SECRET` fails closed
- [x] Identity migrations apply on PostgreSQL
- [x] A visitor can register on the local path
- [x] Review with human before login and TOTP work

### Phase 2: Sessions and mandatory TOTP

- [x] Task 5: Add login, logout, and session-cookie behaviour
- [x] Task 6: Add login and logout UI and gate the shell
- [x] Task 7: Require TOTP enrollment and challenge before workspace access
- [x] Task 8: Add TOTP UI, local QR enrollment, and backup-code display

### Checkpoint: TOTP gate

- [x] Password-only login cannot open the workspace
- [x] TOTP or an unused backup code completes sign-in
- [x] Signed-in shell still has no fake figures

### Phase 3: Recovery, sessions, passkeys, preferences

- [x] Task 9: Add backup-code recovery and honest email-limitation copy
- [x] Task 10: Add session list, session revoke, and password change
- [x] Task 11: Add passkeys without skipping TOTP
- [x] Task 12: Add profile, locale, timezone, and currency preferences
- [x] Task 13: Add identity export, account deletion, and local operator recovery

### Checkpoint: Account management

- [x] Recovery works without outbound email
- [x] Preferences persist with the documented defaults
- [x] Export and deletion work for identity records only

### Phase 4: Hardening, docs, review

- [x] Task 14: Enforce rate limits, optional Turnstile, and no `/api` service-worker cache
- [x] Task 15: Update identity docs, security model, privacy draft, and checklist
- [ ] Task 16: Review identity against the spec

### Checkpoint: Complete

- [ ] Spec success criteria 1–18 are met
- [ ] No ledger, FX, household, paid service, or claimed email delivery was added
- [ ] Ready for review

## Parallelization Opportunities

- Task 2 can start after Task 1.
- Task 4 depends on Task 3.
- After Task 8, Tasks 10, 11, and 12 can proceed independently if needed.
- Task 15 can start after the runtime behaviour exists.
- Do not parallelize migration work with Better Auth mount changes in the same files.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Better Auth schema or plugin API differs from the 2026-12-23 docs | High | Recheck official docs at implementation; pin versions after licence checks |
| Password hashing or D1 batching fails on a future Worker | High | Dogfood on Docker; measure; do not weaken `scrypt` |
| Cookies break because Vite and API are cross-origin | High | Proxy `/api` on the web origin; keep auth first-party |
| Service worker caches authenticated API responses | High | Exclude `/api/*` from runtime caching |
| TOTP secrets leak through logs or third-party QR services | High | Redact logs; render QR locally |
| Email UI claims delivery | High | Show the documented limitation; no fake success |
| Playwright e2e currently starts the API without requiring a usable identity database | Medium | Give identity e2e a real Postgres path before claiming register/login |
| Accidental Cloudflare, Turnstile, or Resend account | High | Ask first; local path works without those accounts |
| Scope creep into ledger or households | High | Identity only; later modules stay unavailable |

## Open Questions

None blocking. Spec assumptions were accepted on 2026-12-23.
