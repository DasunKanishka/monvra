# Pilot readiness

Complete this checklist before the owner stores personal financial data in a hosted installation. Local verification does not authorise deployment. Circle onboarding and household invitations remain blocked until legal review.

## Before deployment

- [ ] The owner has explicitly authorised the chosen host, accounts, and deployment.
- [ ] The host, database, and backup storage remain within free allowances, with no paid plan or billing enabled.
- [ ] Current free-tier limits and usage have been checked against [cloud deployment](CLOUD-DEPLOYMENT.md).
- [ ] Production configuration contains a strong `DATABASE_URL`, `BETTER_AUTH_SECRET`, HTTPS `BETTER_AUTH_URL`, and `MONVRA_OWNER_EMAIL`. Remote database connections verify TLS.
- [ ] The application and migration database roles are separate, following [Docker deployment](DOCKER-DEPLOYMENT.md#separate-database-roles).
- [ ] `BETTER_AUTH_SECRET` and the separate `MONVRA_BACKUP_KEY` are saved in a password manager, away from the backups.
- [ ] Environment files, secrets, and user data are absent from Git and the container image.
- [ ] The upgrade command completed successfully.
- [ ] `pnpm audit --prod` and `pnpm audit` have been reviewed, and [dependency findings](../security/DEPENDENCY-AUDIT.md) are resolved or documented.
- [ ] The [accessibility audit](../accessibility/AUDIT.md) has no unresolved violations.
- [ ] The deployed version's Git commit is recorded, and the application's source link provides the Corresponding Source for that exact version under AGPL-3.0-or-later. The app shell shows the commit beside the link and does not say "with local changes". If the deployed code differs from the linked public source, publish that version and set `MONVRA_SOURCE_URL` (see [source link](DOCKER-DEPLOYMENT.md#source-link)).
- [ ] The owner knows how to follow the [incident-response procedure](INCIDENT-RESPONSE.md).

## After an authorised deployment

- [ ] The public HTTPS address works, HTTP redirects to HTTPS, and responses include the production security headers.
- [ ] `/health/ready` returns 200.
- [ ] The configured owner registered immediately, enrolled TOTP, and saved recovery codes securely.
- [ ] Password and TOTP sign-in work, and any configured passkey works on the public hostname.
- [ ] Registration by another email and household invitation creation and acceptance are refused.
- [ ] Ledger posting, statement import, and report downloads work. Use a separate test installation for synthetic data rather than adding sample transactions to the owner's books.
- [ ] Daily backups are scheduled, a backup reports `verified`, and `status` reports a recent success.
- [ ] An encrypted backup has been copied to another device or provider.
- [ ] A restore drill recovered a backup into a separate empty database and the owner signed in with the original password and TOTP.
- [ ] Database, hosting, and backup usage are within quotas. On Cloudflare, hosted CPU time, memory, and subrequests have been checked for authentication, imports, reports, and exports.
- [ ] The owner checks backup warnings and quotas regularly.

## Before inviting anyone else

- [ ] Legal review of the [privacy draft](../security/PRIVACY-AND-COMPLIANCE.md), processors, and cross-border processing is complete.
- [ ] A separately approved change enables circle onboarding. No existing production setting opens it.
