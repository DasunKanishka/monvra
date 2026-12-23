# Security

## Reporting

Report suspected vulnerabilities privately to the repository owner. Do not open a public issue that includes exploit details, credentials, or personal financial data.

Include:

- The affected path or command
- What you observed
- How to reproduce it without attacking systems you do not own

## Current foundation

This repository is a foundation build. It does not yet store user accounts or ledger records.

Present controls:

- `.env`, `.env.local`, and other env files with values are gitignored. `.env.example` holds keys only.
- The API validates `MONVRA_ENV`, `PORT`, and optional `DATABASE_URL` with Zod and fails closed on invalid env.
- API logs redact keys that look like tokens, cookies, passwords, secrets, or credentials.
- API responses send CSP `default-src 'none'`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.
- The Vite app and preview server send a same-origin CSP, `Referrer-Policy: no-referrer`, framing protection, and a restrictive Permissions-Policy.
- `resources/` stays gitignored.

Not yet implemented, and required before real financial use:

- Registration, login, sessions, 2FA, and recovery
- Authorization on financial endpoints
- Ledger integrity controls
- Independent tested backups
- Production deploy hardening

See `docs/security/SECURITY-MODEL.md`.
