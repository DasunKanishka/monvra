# Spec: hardening — V1

Status: approved  
Approved: 2026-12-26  
Module: `hardening`  
Depends on: all preceding modules in `spec/capability-map.md`  
Intent: `docs/intent/monvra.md`  
Module intent: `docs/intent/hardening.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. Monvra is prepared for two cloud runtimes: a portable Docker container on any host that runs containers, and Cloudflare Workers. Both use PostgreSQL 16 or a compatible newer version. Neon Free is the default hosted database for Cloudflare. The same encrypted backup moves the full installation between hosts.
2. This changes the earlier architecture decision to use Cloudflare D1 for the cloud pilot. Existing D1 migrations and the D1 health adapter remain in the repository but are not extended. Approval of this spec permits updating the architecture decision and the capability map to prepare both deployments. It does not authorise an actual deployment.
3. The first implementation task tests Cloudflare compatibility and measures the heaviest operations: registration, password sign-in, TOTP, ledger posting, statement and XLSX import, Actual Budget migration, PDF and XLSX reports, and account export. Workers Free currently allows 10 ms CPU per request, 128 MB memory, and 50 external subrequests. A local measurement of scrypt with the strength used by Better Auth took about 62 ms. If Cloudflare cannot run an operation within its free limits or cannot support a required API, record that operation as unsupported and continue building the portable container. Cloudflare is marked ready only if every existing feature works there. Local Worker tests do not prove hosted CPU behaviour; hosted measurements remain a pre-use check after the owner authorises a deployment.
4. Production serves the built web app and the API from one origin. The existing development Compose file remains available for local development. A separate production Compose file adds persistent named volumes and backups.
5. Pending import and migration files move to a private PostgreSQL table in production on both runtimes. This keeps them across container restarts, includes them in the same database snapshot as the books, and avoids requiring R2, which bills usage above its free allowance. Existing local development can keep filesystem storage. An upgrade copies existing pending local files into the new table before switching, verifies the copies, and removes the originals only after verification.
6. Backups are operator commands that work against any PostgreSQL database. An always-running Docker deployment runs them on a schedule. Cloudflare and container hosts that sleep use an external scheduler. The module prepares a disabled-by-default GitHub Actions workflow and documents a cron or macOS schedule on the owner's computer. GitHub scheduled workflows run only from the default branch; enabling one there requires the owner's separate action on that branch.
7. Production is for the product owner only. Registration is restricted on the server to one configured owner email, and household invitations and invitation acceptance are refused until legal review. There is no public setting in this module that opens circle onboarding.
8. Tests use synthetic books only. Work stays on local `develop`; `master` stays protected. Pilot recurring cost stays USD 0 / LKR 0.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Make Monvra trustworthy enough for the product owner to use with their own money in the cloud. The owner can deploy the same application to Cloudflare or another container host, sign in with the existing password and second factor, use every existing financial feature, and recover the complete installation after losing the host.

## Current gaps

- `apps/api/src/worker.ts` serves static assets and health only. It does not connect authentication, financial routes, or file storage.
- The Docker image contains only the API. The web app runs separately through Vite.
- `docker-compose.yml` has no named volume and publishes PostgreSQL and API ports on all host interfaces.
- Authentication trusts only local origins, and passkeys use `localhost` as the relying party.
- Backups are documented as unencrypted manual SQL dumps. Restore has not been independently tested.
- Production registration and household invitations are not restricted by the server.
- Local transaction drafts use one browser storage key shared across users and workspaces.
- The ExcelJS dependency findings and the undeclared licence of `buffers` remain unresolved.

## Tech Stack

- Existing Node 22, TypeScript, Hono, React, Vite, Better Auth, Zod, and `pg` `8.23.1`
- PostgreSQL 16; Cloudflare connects with the existing `pg` driver over Workers TCP sockets and `nodejs_compat`. Hyperdrive is optional and must have query caching disabled so revoked sessions and financial reads are never stale
- Backups: PostgreSQL `pg_dump` and `pg_restore`, with client tools at least as new as the database server; AES-256-GCM from Node `crypto`
- Backup storage: a private filesystem directory, or an optional private S3-compatible bucket using AWS Signature Version 4 implemented with Node `crypto`
- Proposed development dependency: pinned `wrangler` `4.177.0` (MIT OR Apache-2.0) for local Worker builds and tests. Check its licence, transitive licences, install scripts, and audit results before adding it
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright, and axe-core

Approval permits the proposed Wrangler dependency and compatible dependency updates or overrides needed to fix the recorded audit findings, provided those checks pass. A replacement for ExcelJS, PDFKit, or another direct runtime dependency requires a separate decision.

## Commands

Existing commands:

```text
Install:          pnpm install --frozen-lockfile
Dev:              pnpm dev
Build:            pnpm build
Lint:             pnpm lint
Format check:     pnpm format:check
Typecheck:        pnpm typecheck
Unit tests:       pnpm test
E2E tests:        pnpm test:e2e
Dependency audit: pnpm audit --prod
Docker dev:       docker compose up --build
```

Proposed commands, added by this module:

```text
Worker build:       pnpm --filter @monvra/api build:worker
Worker local test:  pnpm --filter @monvra/api test:worker
Production build:   docker build -f apps/api/Dockerfile -t monvra .
Production Compose: docker compose -f docker-compose.production.yml --env-file .env.production up --build -d
Backup:             node apps/api/dist/operations.js backup
Restore:            node apps/api/dist/operations.js restore --file <encrypted-file>
Upgrade:            node apps/api/dist/operations.js upgrade
Backup status:      node apps/api/dist/operations.js status
Readiness:          curl -sS http://127.0.0.1:8787/health/ready
```

The restore command reads its target database from `MONVRA_RESTORE_DATABASE_URL`. Secrets are never passed as command-line arguments. Cloud deployment commands remain documented and unrun without authorisation.

## Project Structure

```text
apps/api/Dockerfile                  → production image containing API, web build, fonts, and backup tools
apps/api/src/node.ts                 → Node runtime, same-origin web serving, graceful shutdown
apps/api/src/worker.ts               → Cloudflare runtime using PostgreSQL
apps/api/src/app.ts                  → shared Hono application
apps/api/src/env.ts                  → production configuration validation
apps/api/src/auth.ts                 → configured origins, passkeys, owner-only registration
apps/api/src/operations.ts           → backup, restore, upgrade, and status commands
apps/api/src/*.test.ts               → unit and API integration tests
packages/infra-db/                   → PostgreSQL migrations and database-backed temporary files
packages/infra-files/src/            → existing file storage adapters
apps/web/src/                        → accessibility fixes, scoped drafts, owner backup warning
apps/web/e2e/                        → desktop and mobile browser tests
docker-compose.production.yml        → production container, PostgreSQL, and scheduled backups
wrangler.jsonc                       → Cloudflare configuration with placeholders only
.github/workflows/                   → disabled-by-default external backup workflow
docs/deployment/                     → Docker, cloud, backup, and pilot-readiness runbooks
docs/security/                       → security model, privacy draft, and audit record
docs/research/FREE-INFRASTRUCTURE.md → refreshed free hosting limits
```

File names may change at implementation if the meaning stays the same. `packages/domain` remains free of Cloudflare, D1, R2, Hono, and React imports.

## Code Style

Strict TypeScript, named exports, Zod at boundaries, parameterised SQL, and calm UI copy.

```ts
export function parseEnv(input: Record<string, string | undefined>): AppEnv {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error('Invalid environment');
  }
  return parsed.data;
}
```

- Keep money as integer minor units and posted journals immutable.
- Share application behaviour between Node and Workers; keep runtime-specific code in the entry points and adapters.
- Run external commands with argument arrays, never through a shell.
- Log identifiers needed for operations only: request ID, route pattern, status, duration, and outcome.

## Requirements

### Cloudflare feasibility and runtime

- Build the Worker locally and run it in the local Workers runtime against PostgreSQL with synthetic data.
- Record bundle size, compatibility, CPU time, memory, and database query counts for the operations listed above.
- Create database connections per Worker request or scheduled invocation and close them afterwards. Do not share request-bound connections across requests.
- Preserve ledger transactions. A failed posting rolls back completely on both runtimes.
- Load PDF fonts from bundled Worker assets when that path is supported. Actual Budget migration uses `node:sqlite` and temporary files; test it explicitly.
- Webhooks on Workers retain DNS and private-address checks and do not follow redirects. If equivalent checks cannot run on Workers, disable webhook delivery there and document it.
- If a Cloudflare feature is unsupported, return a clear error for that feature. Do not silently drop data or weaken security.
- Cloudflare configuration contains no D1 requirement. Missing database configuration fails closed for application routes.

### Portable production container

- One image serves the production web build, PWA assets, API, and `/health`. Unknown `/api/*` routes return JSON 404. Client-side navigation returns the web app. Missing static files return 404.
- The container listens on `0.0.0.0` and honours `PORT`. It runs as a non-root user, supports a read-only root filesystem with writable temporary and configured storage paths, and shuts down gracefully on `SIGTERM`.
- The image excludes local env files, `resources/`, user data, and tests where practical. It retains the licence and font notices.
- Production Compose uses named volumes for PostgreSQL and backups, publishes only the application port on loopback for a local TLS reverse proxy, and does not publish PostgreSQL. The runbook documents a TLS reverse proxy and a free hostname option.
- A cloud container host can run the single image with an external PostgreSQL database and no persistent application disk.
- The deployment runbook compares current free options, including Render Free and Oracle Cloud Always Free. Render Free sleeps after 15 minutes and loses local files on restart; Render Free PostgreSQL expires after 30 days. Oracle can reclaim idle Always Free instances. Document these limits and do not promise that any free host is always available.

### Production configuration

- Production requires `DATABASE_URL`, `BETTER_AUTH_SECRET`, an HTTPS `BETTER_AUTH_URL`, and `MONVRA_OWNER_EMAIL`. Missing or invalid values stop startup with an error naming the setting and never its value.
- Reject known placeholder secrets and default development database passwords in production.
- Remote PostgreSQL connections require TLS with certificate verification. Connections to a private Compose database network may use the private network without TLS.
- Trusted origins and passkey relying-party settings derive from the configured public URL. Production does not trust development origins.
- `.env.example` continues to contain keys only. Production env files are gitignored.
- Production startup checks that migrations are current and refuses to serve application traffic if they are pending. Development keeps its existing automatic migration behaviour.
- `/health` remains a liveness response. `/health/ready` returns 503 when the database is unavailable or migrations are pending, without exposing connection details.

### Owner-only access

- Enforce owner-only registration in the Better Auth user-creation hook, covering every registration path. Only the configured email can create an account, and only one production user can exist, including under concurrent requests.
- Restoring an existing installation preserves its owner account.
- In production, refuse household invitation creation and acceptance, and refuse any other path that adds a different member. Existing personal workspaces continue to work.
- Development and existing household tests retain their current behaviour so household isolation remains tested.
- The UI explains that registration and invitations are unavailable in this private pilot.

### Security

- Review every API route for authentication, verified second factor, workspace membership, and write-role enforcement. Add a route-inventory test so a newly added route must be classified as public or protected.
- Apply CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and the existing Permissions-Policy to production web and API responses on both runtimes. Turnstile origins are added only when configured.
- Set `Cache-Control: no-store` on API responses containing account or financial data. Hashed static assets may be cached; HTML and the service worker revalidate. The service worker continues to avoid caching API and health responses.
- Reject cookie-authenticated state-changing requests from foreign origins. Preserve bearer-authenticated `/api/v1` requests. Do not enable credentialed wildcard CORS.
- Limit request bodies before parsing: 2 MiB for ordinary API requests and 12 MiB for migration requests, including requests without `Content-Length`. Existing maximum supported imports must still fit.
- Keep database-backed authentication rate limits. Derive client IP only from the configured trusted proxy or Cloudflare's `CF-Connecting-IP`; ignore spoofed forwarding headers otherwise.
- Add a shared database-backed limit for expensive authenticated operations, such as imports, migrations, report generation, and account export: 30 requests per user per minute across those operations. Return 429 with `Retry-After`.
- Give webhook requests a 5-second timeout. Recheck destination addresses and prevent connections to private, loopback, link-local, and metadata addresses in production, including DNS rebinding where the runtime permits connection pinning.
- Return generic errors without stack traces. Add structured request logs with a generated request ID, route pattern, status, and duration, excluding query strings, bodies, cookies, and financial contents.
- Scope local transaction drafts to the signed-in user and selected workspace. Preserve existing drafts without displaying unassigned legacy drafts automatically: tell the user an older draft exists on the device and allow them to restore it explicitly into the current workspace or delete it. Delete that user's drafts after account deletion.
- Delete pending temporary files on commit, discard, and account deletion. Remove abandoned pending import files after 7 days and mark the affected preview as expired so it cannot be committed partially.
- Document separate database roles for migrations and application access. The application role cannot create schemas or roles; the migration role owns schema changes.
- Review account export and deletion across all current tables, including any new tables.
- Run `pnpm audit --prod` and a full dependency audit. Fix reachable critical and high findings. Resolve or document the `buffers` licence issue. Any deferred finding records reachability, mitigation, reason, and review date.
- Check tracked files and Git history for committed secrets without printing secret values.

### Backups and recovery

- Create a consistent full-database backup, including identity, ledger, all financial modules, and pending temporary files stored in PostgreSQL.
- Encrypt before writing to persistent storage using AES-256-GCM with a unique nonce and a separate `MONVRA_BACKUP_KEY`. Do not write plaintext dumps to disk; stream through encryption. Restore may use a restricted temporary directory, removed on success or failure.
- Keep `BETTER_AUTH_SECRET` and the backup key outside the backup. The runbook tells the owner to save both separately in a password manager. Losing the backup key makes backups unreadable; losing `BETTER_AUTH_SECRET` prevents decryption of TOTP data.
- Support a local backup directory and an optional private S3-compatible destination. Cloud deployments must use a destination independent of the application host. Document copying an encrypted backup to another device or provider.
- Limit stored backup usage with a configurable cap, default 5 GiB. If a new backup would exceed the cap, fail with a clear error and retain existing backups.
- Run daily backups. Retain the latest successful backup from each of the 7 most recent days with backups and from each of the 4 most recent ISO weeks, without duplicating files. Retain the 3 most recent pre-upgrade backups separately. Manual backups follow the daily retention category.
- Delete old backups only after the new backup has been written and verified. Retention deletes only files created and recognised as Monvra backups.
- Prevent overlapping backups and upgrades with a PostgreSQL advisory lock held on one dedicated connection.
- Before applying pending migrations to an existing database, create and verify an encrypted pre-upgrade backup. If backup fails, do not migrate. A completely empty database can be initialised without a backup.
- Apply each migration and its migration record in one transaction. Fix the existing migration lock so locking, migration, and unlocking use the same connection.
- Restore only into a separate empty database. Verify authentication tag, format version, and schema compatibility before writing. If decryption or restoration fails, the live database remains unchanged and the target is not reported as restored.
- After restoring, remove sessions and pending authentication challenges so users sign in again. Verify table counts, foreign keys, balanced journals per currency, and derived account balances. The operator then switches the application to the restored database.
- Record backup outcome and time. Show the production owner an accessible warning when the last backup failed or no successful backup exists within 36 hours. Other users cannot read backup status.
- Document that deleted personal data remains in encrypted backups until those backups expire, normally within about five weeks, and that copies saved by the owner are under the owner's control. After restoring an older backup, the operator must reapply any account deletions that occurred after that backup; document this manual procedure.

### Accessibility

- Audit every main screen against WCAG 2.2 AA on desktop and mobile, in light and dark themes: registration, sign-in, authenticator enrollment and challenge, accounts, transactions, reconciliation, imports, budgets, planning, investments, business, intelligence, reports, household, developer platform, FX, and account settings.
- Include empty, loading, validation-error, and dialog states where relevant.
- Fix all axe violations and manually check keyboard navigation, visible focus, dialog focus, form errors, 200% zoom, 320 CSS pixel reflow, and reduced motion.

### Operations and readiness

- Write a pilot-readiness checklist covering configuration, owner registration, TOTP, backups, restore drill, dependency audit, accessibility, HTTPS, free-tier quotas, and the AGPL source offer for the deployed version.
- Document upgrade and rollback. Application rollback uses the previous image or Worker version; if the database schema changed incompatibly, restore the pre-upgrade backup into a new database.
- Document incident response: revoke sessions and API keys, rotate secrets, preserve relevant redacted logs, and restore from backup.
- The privacy draft lists Cloudflare, Neon, and optional backup storage as potential processors and remains a draft for legal review.

## Testing Strategy

- Unit: production environment validation; origin and passkey configuration; encryption round trip; wrong key, truncation, and tampering; retention selection; request limits; log redaction
- API integration: every route's access classification; unauthenticated, unverified, non-member, removed-member, and viewer requests; owner-only registration including concurrent attempts; blocked invitations; cross-origin writes; rate limits; oversized bodies; webhook timeouts and refused destinations
- Backup integration: create synthetic data across all modules, back up, restore into a separate PostgreSQL database, sign in with the original password and TOTP, and compare balances and records. Test failed backups, failed pre-upgrade backups, non-empty restore targets, and concurrent operations
- Migration: upgrade a database from the previous schema after a backup; verify existing data remains; verify copying existing pending files
- Container: build and run the production image, open the web app, register, enroll TOTP, post a transaction, import a statement, download PDF and XLSX, restart the container, and confirm persistence
- Worker: run the same core flow in the local Workers runtime for each supported feature and record unsupported features
- E2E: existing desktop and mobile tests plus accessibility checks across all main screens; draft isolation between users and workspaces; backup warning
- Manual: keyboard and visual accessibility checks, and a restore drill following only the written runbook

Do not claim a check passed unless it was run. Distinguish local verification from checks that still require an authorised cloud deployment.

## Boundaries

- Always: use synthetic data for tests; keep production access limited to the owner; encrypt backups; restore into a separate empty database; back up before upgrades; preserve ledger integrity and password hashing strength; keep secrets out of Git and logs; run lint, typecheck, unit tests, build, format check, and e2e tests before completion
- Ask first: creating cloud accounts or resources; deploying; pushing; changing `master`; enabling paid plans or billing; adding dependencies beyond those approved here; changing password hashing; opening registration or invitations to other users; restoring over or deleting any existing real database
- Never: weaken security to fit free-tier limits; store unencrypted backups; overwrite the live database during restore; delete the last valid backup; mix sample data into real books; log financial contents or secrets; claim hosted readiness from local tests alone; claim legal compliance

## Success Criteria

1. Lint, typecheck, unit tests, build, format check, and desktop and mobile e2e tests pass.
2. The first task records Cloudflare feasibility results. The Cloudflare Worker runs against PostgreSQL locally, and each feature is recorded as supported, unsupported, or awaiting hosted verification.
3. One production container serves the web app and API, runs as non-root, and preserves data across restarts.
4. Both runtimes reject unsafe or incomplete production configuration and use the configured HTTPS origin for authentication and passkeys.
5. Production permits only the configured owner to register and blocks circle onboarding on the server.
6. Security tests cover access control across all routes, headers, cross-origin requests, request limits, rate limits, webhooks, and log privacy.
7. Encrypted daily and pre-upgrade backups work, retention preserves valid backups, and a restore into a separate database recovers all records and allows the owner to sign in.
8. A backup created from one runtime restores into the other supported runtime.
9. Failed backups stop upgrades, and failed restores leave the live database unchanged.
10. The owner sees a warning when backups fail or become overdue.
11. Local drafts are isolated by user and workspace, and abandoned temporary import files expire.
12. Dependency audit and licence findings are fixed or explicitly documented with mitigations; no reachable critical or high vulnerability remains unresolved.
13. Accessibility audit findings are fixed, with automated and manual results recorded.
14. README, CHANGELOG, architecture decisions, capability map, deployment and recovery runbooks, security model, privacy draft, and E5 in the feature checklist describe the verified state and remaining limits.
15. Nothing is deployed or pushed, no paid service is required, and circle onboarding remains blocked.

## Out of Scope (Deferred)

- Actual deployment, cloud account creation, and hosted verification — require owner authorisation
- Cloudflare D1 implementation — both runtimes use PostgreSQL
- Paid hosting and paid monitoring services
- Circle onboarding — blocked until legal review
- Outbound email, translation files, PDF statement import, and generative AI — previously deferred
- Antivirus scanning of uploads — existing file validation and size limits remain; no free scanning service is required
- Multi-region hosting and high availability

## Open Questions

None blocking if these assumptions are accepted: PostgreSQL on both runtimes, an early Cloudflare feasibility check, database storage for pending imports, external scheduling for hosts that sleep, and owner-only production access.

## References

Retrieved 2026-12-26:

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/
- https://developers.cloudflare.com/hyperdrive/platform/pricing/
- https://developers.cloudflare.com/r2/pricing/
- https://neon.com/docs/introduction/plans
- https://render.com/docs/free
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
