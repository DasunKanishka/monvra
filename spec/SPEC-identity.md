# Spec: identity — V1

Status: approved  
Approved: 2026-12-23  
Module: `identity`  
Depends on: `foundation`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns registration, login, logout, sessions, TOTP 2FA, passkeys, recovery, profile, locale, timezone, and primary-currency preferences. FX rates belong to `fx`. Ledger accounts belong to `ledger`. Households, invites, and roles belong to `household`.
2. The product owner dogfoods first on the local Docker/PostgreSQL path. Circle onboarding stays blocked until legal review. This module does not deploy Cloudflare, buy a domain, or create a Resend account.
3. Auth library is Better Auth, as accepted in ADR-005. Official docs retrieved 2026-12-23 confirm MIT licence, Hono mounting, PostgreSQL, native D1, TOTP, backup codes, passkeys, HTTP-only cookies, and rate limiting. Exact package versions are pinned at implementation after licence and maintenance checks.
4. Sign-in identifier is email plus password. Display name is required at registration. Social login, magic links, SMS, and email-OTP 2FA are out of this module.
5. TOTP enrollment is mandatory before the authenticated workspace is usable. Password-only access to financial surfaces is not allowed. Passkeys are an additional sign-in method and do not skip TOTP.
6. Outbound mail to other users is unavailable until a verified sending domain is authorised. The UI never claims that a reset, verification, or invite email was delivered. Recovery uses authenticated password change, TOTP backup codes, and a local operator path.
7. Turnstile is required on registration and login when Turnstile keys are configured. Local and Docker development work without a Cloudflare account. Creating Turnstile widgets remains ask-first. Missing keys are a documented bot-protection gap, not a silent skip of rate limiting.
8. Default preferences for a new user are International English, `Asia/Colombo`, and `LKR`. The user can change those preferences. Changing primary currency stores a preference only; it does not convert historical amounts.
9. Identity schema is added through explicit Monvra migrations for PostgreSQL and D1. Better Auth CLI migrate is not the production migration path.
10. Session credentials stay in HTTP-only cookies. Tokens are not stored in `localStorage`. The PWA service worker must not cache `/api/*` or authenticated HTML as if it were a public shell.
11. Pilot recurring cost stays USD 0 / LKR 0. Work continues on `develop`. `master` stays protected.
12. Workers Free CPU is 10 ms per request. Cloudflare’s own limits page, retrieved 2026-12-23, notes that authentication workloads typically use 10–20 ms. Better Auth hashes passwords with `scrypt`. This module measures that cost. It does not weaken hashing to fit the Free CPU cap. Docker/local remains the dogfood runtime if Workers Free cannot verify `scrypt` honestly.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a real account on the existing foundation shell, with credentials, sessions, and preferences that later modules can trust.

The user of this module is the product owner, running Monvra locally first. Success means they can register, enroll TOTP, sign in, manage sessions and recovery without fake email delivery, set locale/timezone/currency preferences, export and delete the identity record, and still see honest unavailable states for ledger and later modules. No sample financial data appears.

## Tech Stack

Accepted from research and rechecked against official docs on 2026-12-23:

- Auth: Better Auth (MIT), email and password, two-factor plugin (TOTP + backup codes), passkey plugin (`@better-auth/passkey`)
- API: existing Hono app; mount Better Auth at `/api/auth/*` using the documented Hono `app.all` handler
- Persistence: PostgreSQL for Docker/local; D1 for a future authorised cloud path. Better Auth 1.5+ documents native D1 and uses `batch()` because D1 has no interactive transactions
- Cookies: HTTP-only; `Secure` in production; SameSite suitable for the same-origin app
- Validation: Zod at Monvra-owned HTTP boundaries; Better Auth validates its own auth payloads
- UI: existing React, Vite, Tailwind, and design-system primitives
- Bot protection: Cloudflare Turnstile when keys exist
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No Clerk, paid auth SaaS, paid email, or mandatory custom domain.

Application dependencies must remain compatible with `AGPL-3.0-or-later`. Better Auth telemetry stays disabled.

Sources:

- https://better-auth.com/docs/integrations/hono
- https://better-auth.com/docs/guides/cloudflare
- https://better-auth.com/docs/plugins/2fa
- https://better-auth.com/docs/plugins/passkey
- https://better-auth.com/docs/authentication/email-password
- https://better-auth.com/docs/concepts/session-management
- https://better-auth.com/docs/concepts/cookies
- https://better-auth.com/docs/concepts/rate-limit
- https://better-auth.com/docs/adapters/postgresql
- https://better-auth.com/blog/1-5
- https://github.com/better-auth/better-auth/blob/main/LICENSE.md
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/turnstile/plans/

## Commands

Existing foundation commands remain. Identity adds no separate package manager.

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

Vite dev and preview proxy `/api` to the local API so auth cookies stay first-party on `127.0.0.1`. Cloud deploy commands stay documented and unrun without authorisation.

## Project Structure

```
apps/web/src/app/                 → auth screens, gated shell, settings surfaces
apps/web/src/components/auth/     → registration, login, TOTP, recovery, session UI
apps/api/src/                     → Hono app, Better Auth mount, preference routes
packages/infra-db/migrations/     → identity SQL for Postgres and D1
packages/domain/                  → preference types only if they stay host-independent
docs/security/SECURITY-MODEL.md   → identity controls
docs/security/PRIVACY-AND-COMPLIANCE.md
docs/FEATURE-CHECKLIST.md
.env.example                      → new keys only: BETTER_AUTH_SECRET, optional Turnstile keys
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Auth tables follow Better Auth’s documented core schema (`user`, `session`, `account`, `verification`) plus two-factor and passkey tables. Preference fields live on the user record or a dedicated preferences table keyed by user id. Credentials stay in the auth subsystem, not in financial tables.

## Code Style

Keep the foundation style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type UserPreferences = {
  locale: 'en';
  timeZone: string;
  primaryCurrency: string;
};

export function requireSession(
  session: { userId: string } | null,
): { userId: string } {
  if (!session) {
    throw new Error('unauthenticated');
  }
  return session;
}
```

Rules:

- Fail closed when `BETTER_AUTH_SECRET` is missing or too short
- Never log passwords, session tokens, TOTP secrets, backup codes, or cookies
- Auth errors shown to the user stay generic; they do not reveal whether an email is registered when that can be avoided
- QR codes for TOTP enrollment are rendered locally. The TOTP URI is not sent to a third-party QR service
- Unfinished later modules stay unavailable after login

## Testing Strategy

- Unit: env validation for auth secrets, preference validation, log redaction of auth fields, password-length rules
- API/integration: registration, login, logout, session cookie flags, unauthenticated rejection, TOTP challenge before a full session, backup-code use, rate-limit response, CSRF/origin rejection where cookies are used
- Component: registration, login, TOTP enrollment, recovery, settings forms, signed-out and signed-in shell
- E2E: register, enroll TOTP, sign in, sign out, and recover with a backup code on desktop and a mobile viewport; keyboard can complete login and TOTP; no finance figures appear
- Accessibility: axe or equivalent on auth and settings screens; WCAG 2.2 AA remains the target
- Boundary: domain package still has no host or auth-library imports
- Docker: Compose path can register and sign in against PostgreSQL

Do not claim a check passed unless it was run. TOTP secrets used in tests are generated fixtures, not real user secrets.

## Boundaries

- Always: keep `resources/` gitignored; hash passwords with Better Auth’s documented `scrypt` unless a later reviewed change replaces it; use HTTP-only cookies; require TOTP before workspace access; enable rate limiting; keep telemetry off; fail closed on missing auth secret; write explicit Postgres and D1 migrations; hide unfinished modules; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: creating Cloudflare, Turnstile, Resend, or other hosted accounts; deploying; buying a domain; enabling paid plans; adding a dependency whose licence is unclear; changing password hashing cost; opening public hosted registration
- Never: store tokens in `localStorage`; log secrets; claim email delivery without a working sender; skip recovery; weaken hashing to fit Workers Free CPU; implement ledger, FX rates, households, or API keys in this module; show fake financial data; mix sample data into a real workspace; treat UI hiding as access control

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. A visitor can register with name, email, and password on the local/Docker path.
3. After registration, the user must enroll TOTP and store backup codes before the authenticated workspace opens.
4. Login with password alone does not create a usable workspace session when TOTP is enabled. TOTP or a unused backup code completes sign-in.
5. Logout clears the session. The user can list active sessions and revoke another session.
6. Password change requires the current password and can revoke other sessions.
7. Passkeys can be added from an authenticated session and used to start sign-in. TOTP is still required before workspace access.
8. Recovery works without outbound email: authenticated password change, backup codes, and a documented local operator path for the dogfood database. The UI states the email limitation instead of claiming delivery.
9. Profile, locale, timezone, and primary currency can be viewed and updated. New users default to International English, `Asia/Colombo`, and `LKR`.
10. Unauthenticated requests to preference and later financial endpoints fail closed.
11. Auth cookies are HTTP-only. Production cookies are `Secure`. Session tokens are absent from `localStorage`.
12. Registration, login, and TOTP endpoints are rate-limited. Better Auth’s documented account lockout after repeated failed second-factor attempts remains enabled.
13. When Turnstile keys are configured, registration and login require a valid Turnstile token. When keys are absent, the app still rate-limits and documents the missing bot check.
14. The signed-in shell still shows no fake balances, transactions, or charts. Later modules remain unavailable.
15. The user can export identity and preference data and delete the account after password confirmation. Deletion removes identity records. Ledger deletion is out of scope because the ledger does not exist yet.
16. Identity migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
17. Security model, privacy draft, feature checklist, README, and CHANGELOG describe the identity behaviour and the email/Turnstile/Workers CPU limitations.
18. No mandatory paid service is added. Better Auth and new packages are MIT or otherwise AGPL-compatible, with telemetry disabled.

## Out of Scope (Deferred)

- FX catalogue, rate history, and conversion snapshots — `fx`
- Ledger accounts, journals, and financial authorization beyond “must be signed in” — `ledger`
- Full financial data export of books — `ledger` / `import-export`
- Households, invites, roles — `household`
- Public developer API keys — `developer-platform`
- Email verification, password-reset mail, and invite mail — until a sending domain is authorised
- Social login, magic links, SMS, email-OTP 2FA
- Production Cloudflare deploy, Turnstile widget creation, custom domain
- Circle onboarding and lawyer-reviewed privacy/terms
- Weakening `scrypt` or moving to Workers Paid to chase the 10 ms CPU cap

## Open Questions

None blocking if the assumptions above are accepted. The items most likely to need a correction are mandatory TOTP before workspace access, passkeys not skipping TOTP, and local operator recovery while email is unavailable.
