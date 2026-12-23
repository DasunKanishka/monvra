# Security model

Status: identity and FX draft. This is not a completed production security review.

## Assets

Current assets include account credentials, session cookies, TOTP secrets, backup codes, passkey records, preference fields, and the owner’s manual FX rates and conversion snapshots. Future assets include ledger records, imported statements, and household data. The current build holds no ledger balances or invented market rates.

## Trust boundaries

- Browser to web app
- Web app to same-origin `/api` and `GET /health`
- Node API to PostgreSQL
- Worker to D1, after a future authorised deploy
- Local env files and process environment
- Optional Cloudflare Turnstile, only when keys are configured

## Current controls

- Fail closed on invalid API env, including a missing or short Better Auth secret.
- Better Auth handles registration, password sign-in, sessions, TOTP, backup codes, and passkeys. Telemetry is off.
- Workspace, preference, session, export, deletion, currency catalogue, FX rate, conversion, and snapshot routes require an enrolled session whose second factor has been verified.
- Password sign-in for an enrolled user starts a TOTP challenge. A passkey sign-in still requires TOTP before workspace access.
- Auth cookies are HTTP-only. `Secure` follows `MONVRA_ENV === 'production'`.
- Better Auth database rate limiting covers registration, login, and TOTP. Account lockout after repeated failed second-factor attempts stays enabled.
- Turnstile is enforced when both keys exist. Absent keys leave a documented bot-protection gap. Rate limiting is not skipped in that case.
- Account export returns identity, preference, session, passkey metadata, and that user’s FX rates and snapshots without secrets. Deletion requires password confirmation and removes FX rows through owner cascade.
- FX queries filter by the enrolled user id. One user cannot read another user’s rates or snapshots. Missing rates fail closed.
- FX rates are manual or user-override only. This build does not scrape CBSL or call a paid FX API.
- Parameterised SQL is used for Monvra-owned preference, export, session, FX, and operator queries.
- React output encoding for shell copy.
- Security headers on the API and on the Vite preview server, including `script-src 'self'`. Turnstile script and frame origins are added only when a site key is configured.
- The local Vite development server allows the React Refresh inline preamble and the HMR websocket. That exception is not used by preview or production.
- The service worker uses network-only handling for `/api/*` and `/health`.
- Secret redaction in structured API logs.
- Gitignore for env files with values and for `resources/`.
- Passwords stay on Better Auth `scrypt`. Workers Free allows 10 ms CPU per request. This module does not weaken hashing to fit that cap. Docker and local Node remain the dogfood runtime if a Worker cannot verify `scrypt` honestly.

## Deferred controls

Ledger authorization, file-upload scanning, ledger audit, independent tested backups, automatic FX ingestion, and production deploy hardening belong to later modules. Do not treat this build as ready for real books.

Email verification, password-reset mail, and invite mail stay unavailable until a sending domain is authorised. The UI does not claim delivery.

## Logging

API logs are JSON. Keys matching authorization, cookie, password, secret, token, or credential are replaced with `[redacted]`. Transaction descriptions, balances, and full conversion payloads must stay out of logs when those records exist.

## Dependencies

Application packages are pinned and must remain compatible with `AGPL-3.0-or-later`. Runtime licences checked at implementation include React MIT, Tailwind MIT, Vite MIT, `vite-plugin-pwa` MIT, Better Auth MIT, `@better-auth/passkey` MIT, `qrcode` MIT, Inter and Playfair Display OFL-1.1. Playwright is Apache-2.0. axe-core is MPL-2.0 and is a development dependency.

## Reporting

See `SECURITY.md`.
