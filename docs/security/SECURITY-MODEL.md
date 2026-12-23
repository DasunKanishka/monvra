# Security model

Status: foundation draft. This is not a completed production security review.

## Assets

Future assets include credentials, sessions, ledger records, imported statements, and household data. The foundation currently holds no user financial records.

## Trust boundaries

- Browser to web app
- Web app to `GET /health`
- Node API to PostgreSQL
- Worker to D1, after a future authorised deploy
- Local env files and process environment

## Current controls

- Fail closed on invalid API env.
- Validate the only live HTTP surface, `GET /health`, as a read of persistence health.
- Parameterised SQL in the Postgres migration recorder.
- React output encoding for shell copy.
- Security headers on the API and on the Vite preview server, including `script-src 'self'`.
- The local Vite development server allows the React Refresh inline preamble and the HMR websocket. That exception is not used by preview or production.
- Secret redaction in structured API logs.
- Gitignore for env files with values and for `resources/`.

## Deferred controls

Identity, session cookies, CSRF, Turnstile, rate limits, authorization, file-upload scanning, and ledger audit belong to later modules. Do not treat the foundation as ready for real books.

## Logging

API logs are JSON. Keys matching authorization, cookie, password, secret, token, or credential are replaced with `[redacted]`. Transaction descriptions and balances must stay out of logs when those records exist.

## Dependencies

Application packages are pinned and must remain compatible with `AGPL-3.0-or-later`. Foundation UI runtime licences checked at implementation: React MIT, Tailwind MIT, Vite MIT, `vite-plugin-pwa` MIT, Inter and Playfair Display OFL-1.1. Playwright is Apache-2.0. axe-core is MPL-2.0 and is a development dependency.

## Reporting

See `SECURITY.md`.
