# Deployment and recovery verification

Date: 2026-12-26

All checks below ran locally with synthetic data and isolated databases. Nothing was deployed or pushed.

## Production container and restore drill

An isolated Docker Compose project used the production image, production configuration, a read-only application filesystem, and separate named volumes.

- Before migration, `/health/ready` returned 503. The upgrade command initialised the database, after which the application became ready. The container ran as user 1000.
- The container served the web app and security headers, refused registration by another email, registered the owner, and enrolled TOTP. Passkey options used the configured hostname, and household invitations were refused.
- The owner created an account, posted an opening balance, imported a CSV statement, loaded the combined report, and downloaded PDF and XLSX reports. A cross-origin write was refused.
- Restarting the container preserved records, the session, and a pending import.
- Both scheduled and manual backups reported `verified`; the copied backup was encrypted.
- Restore refused a wrong key, the live database, and a non-empty target. Restoring into a separate empty database recovered 74 tables and preserved financial records and pending files.
- After switching to the restored database, the previous session was rejected. The owner signed in with the original password and TOTP.
- The same backup was restored for a local Cloudflare Worker in production mode. The Worker rejected the old session, accepted password and TOTP sign-in, returned the reports, refused other users and invitations, and committed the pending import.
- A backup of the Worker database was restored into another empty database served by the container. Records matched, and the owner signed in again.
- The container stopped with exit code 0. Its logs did not contain the test secrets or the imported transaction description.

## Local Worker checks

`pnpm --filter @monvra/api test:worker`, with `MONVRA_CHECK_CONTAINER_IMAGE=monvra:production-check`, passed registration, password and TOTP sign-in, ledger posting, CSV and XLSX imports, PDF and XLSX reports, account export, Firefly III migration, webhook checks, and ledger rollback. Actual Budget migration returned the expected unsupported-feature response without changing stored data. Restoration succeeded in both directions between the Worker and the container.

## Browser checks

`pnpm test:e2e` runs desktop and mobile projects in headless Chrome against a separate database. The first full run passed 45 of 46 tests. The remaining mobile test used an ambiguous locator for the Imports empty state; scoping that locator to the Imports panel fixed it. The subsequent full run passed all 46 desktop and mobile tests.

## Pending hosted checks

The following require an authorised deployment:

- Public DNS, HTTPS certificates, and the deployed reverse proxy
- Hosted Cloudflare CPU time, memory, and subrequest usage
- Hosted Neon or other remote PostgreSQL connections
- Remote backup storage and externally scheduled backups
- Passkey use on the public hostname

## Final review against the hardening specification

| Criterion | Verification evidence |
| --- | --- |
| 1. Quality gates | `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm format:check` passed. `pnpm test` passed 741 tests in 145 files. `pnpm test:e2e` passed all 46 desktop and mobile tests. |
| 2. Cloudflare feasibility | [Cloudflare feasibility](../research/CLOUDFLARE-FEASIBILITY.md) records measurements and support status. The Worker build and local Worker checks passed. Actual Budget migration remains unsupported on Workers. |
| 3. Production container | The production container drill above verified same-origin serving, non-root execution, and persistence across restart. |
| 4. Production configuration | `apps/api/src/env.test.ts`, `apps/api/src/app.auth.test.ts`, and `apps/api/src/worker.test.ts`; both runtimes used the configured HTTPS origin in the production drill. |
| 5. Owner-only access | `apps/api/src/app.production-access.test.ts`, including concurrent registration; both runtimes refused another user and household invitations in the drill. |
| 6. Security | `apps/api/src/app.access-control.test.ts`, `app.security.test.ts`, `security-headers.test.ts`, `app.request-limits.test.ts`, `webhooks.test.ts`, and `log.test.ts` in the same directory. |
| 7. Backups and restore | `apps/api/src/backup.test.ts`, `backup-storage.test.ts`, `operations.test.ts`, and `restore.test.ts`; the production drill restored 74 tables and the owner signed in again. |
| 8. Cross-runtime restore | Restoration passed in both directions in the Worker check and in the production drill. |
| 9. Failed backups and restores | `apps/api/src/operations.test.ts` and `apps/api/src/restore.test.ts`; the drill refused a wrong key, the live database, and a non-empty target without changing live records. |
| 10. Backup warnings | `apps/api/src/app.backup-status.test.ts` and `apps/web/src/components/shell/backup-status.test.tsx`. |
| 11. Drafts and temporary files | `apps/web/src/lib/ledger-drafts.test.ts`, `packages/infra-db/src/temporary-files.test.ts`, and `apps/api/src/app.production-imports.test.ts`. |
| 12. Dependencies | Final `pnpm audit --prod` found no known vulnerabilities. Full `pnpm audit` found three moderate development-only vulnerabilities, documented with mitigations in [dependency audit](../security/DEPENDENCY-AUDIT.md). |
| 13. Accessibility | [Accessibility audit](../accessibility/AUDIT.md) and the desktop and mobile accessibility browser tests. |
| 14. Documentation | README, changelog, architecture, capability map, deployment and recovery runbooks, security model, privacy draft, and E5 describe the verified local state and remaining limits. |
| 15. Local, zero-cost, owner-only work | Work remains on local `develop`, unpushed and undeployed. No paid service is required. Circle onboarding remains blocked. |

Review findings fixed during final verification: the Reports screen now loads all views in one request to avoid exhausting the shared rate limit; the mobile migration browser test scopes its empty-state locator to Imports; authentication tests use a separate database; and test cleanup waits for database connections to close before dropping isolated databases.
