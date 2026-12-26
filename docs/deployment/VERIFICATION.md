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
