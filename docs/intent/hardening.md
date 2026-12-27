# Hardening — Statement of Intent

Confirmed: 2026-12-26
Parent intent: `docs/intent/monvra.md`
Module: `hardening`

## Outcome

Make Monvra secure, accessible, and recoverable, and prepare it for deployment to Cloudflare Workers or any other cloud host that runs Docker containers.

## User

You first, using your own real finances in the cloud; later, a small known circle after legal review.

## Why now

All preceding modules are complete, and hardening is the final module before you use Monvra in the cloud.

## Success

A portable production container serves the web app and API together, and Cloudflare Workers can run Monvra with hosted PostgreSQL such as Neon Free. Both use the same database format, with encrypted daily backups, a backup before upgrades, and a tested restore. Security, dependency, and accessibility issues are reviewed and fixed. Cloudflare's heaviest operations are tested first; if its free limits prevent full operation, those limits are documented and the container deployment becomes the recommended option.

## Constraint

Pilot cost stays USD 0 / LKR 0, with full password security and ledger integrity. All work stays local on `develop` until you authorise a deployment.

## Out of scope

Actually deploying or creating cloud accounts, paid hosting, Cloudflare D1 support, and inviting other users before legal review.
