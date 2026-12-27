# Security

## Reporting

Report suspected vulnerabilities privately to the repository owner. Do not open a public issue that includes exploit details, credentials, or personal financial data.

Include:

- The affected path or command
- What you observed
- How to reproduce it without attacking systems you do not own

## Current build

This repository stores identity records, manual FX records, and owner-scoped ledger books on the local and Docker path.

Present controls:

- `.env`, `.env.local`, and other env files with values are gitignored. `.env.example` holds keys only.
- gitleaks scans staged changes before each commit and every commit in CI. Tests generate their secrets when they run.
- The API validates `MONVRA_ENV`, `PORT`, optional `DATABASE_URL`, `BETTER_AUTH_SECRET`, and optional Turnstile keys with Zod and fails closed on invalid env.
- `BETTER_AUTH_SECRET` must be at least 32 characters.
- Passwords are hashed with Better Auth `scrypt`. Hashing cost is not reduced to fit Workers Free CPU.
- Session credentials stay in HTTP-only cookies. Production cookies are `Secure`. Session tokens are not stored in `localStorage`.
- TOTP enrollment is required before the workspace opens. Passkeys can start sign-in and still require the second factor.
- Registration, login, and TOTP endpoints are rate-limited. Repeated failed second-factor attempts lock the account.
- Turnstile is required on registration and login only when both Turnstile keys are configured. When the keys are absent, the missing bot check is documented and rate limiting stays on.
- The PWA service worker does not cache `/api/*` or `/health`.
- Account deletion requires the current password. Identity export omits password hashes, session tokens, TOTP secrets, and passkey public keys. Export includes that user’s FX and ledger records.
- Ledger queries filter by the enrolled user. Posted journals stay immutable.
- Email reset is unavailable. There is no public HTTP operator-reset endpoint. Local operator recovery is documented in `docs/deployment/DOCKER-DEPLOYMENT.md`.
- API logs redact keys that look like tokens, cookies, passwords, secrets, or credentials.
- API responses send CSP `default-src 'none'`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.
- The Vite app and preview server send a same-origin CSP, `Referrer-Policy: no-referrer`, framing protection, and a restrictive Permissions-Policy. Turnstile origins are added only when a site key is configured.
- `resources/` stays gitignored.

Not yet implemented, and required before a production launch:

- Independent tested backups
- Production deploy hardening

Legal review is required before inviting anyone beyond the product owner. Cloud deploy remains ask-first.

See `docs/security/SECURITY-MODEL.md`.
