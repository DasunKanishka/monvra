# Implementation Plan: hardening — V1

Status: approved
Approved: 2026-12-26

Source spec: `spec/SPEC-hardening.md`

## Overview

Prepare Monvra for cloud deployment on Cloudflare Workers and any host that runs Docker containers. Both runtimes use PostgreSQL. This module adds encrypted backups and verified recovery, restricts production to the owner, and fixes security, dependency, privacy, and accessibility issues. Work stays on local `develop`, undeployed, at zero recurring cost.

## Architecture Decisions

- Start with a local Cloudflare feasibility check covering authentication, ledger writes, imports, Actual Budget migration, reports, and account export. Record compatibility, CPU time, memory, bundle size, and query counts. If a feature exceeds free limits or needs an unsupported API, document it and continue with the portable container. Keep password hashing unchanged.
- Build backup and restore before switching production to explicit upgrades, so every production upgrade of an existing database has a verified backup.
- Use additive PostgreSQL migrations for temporary import files, backup status, and shared rate limits. Keep the existing development Compose setup. Add a separate `docker-compose.production.yml`.
- Use one operator backup format for both runtimes: a PostgreSQL custom-format dump encrypted with AES-256-GCM. Store it in a private directory or an optional S3-compatible bucket. Restore only into a separate empty database.
- Store pending production imports in PostgreSQL so they persist across container restarts and are captured in the same backup. Copy and verify existing local pending files during upgrade.
- Share the Hono application between Node and Workers. Keep connection lifecycle, static serving, and scheduling in runtime-specific entry points.
- Enforce owner-only production access on the server. Preserve development and test behaviour for existing household tests.
- Use failing tests before behaviour changes. All tests and restore drills use isolated databases and synthetic data.

## Dependency Graph

```
Cloudflare feasibility ── dependency audit
          │
          ▼
production configuration and authentication
          │
          ├── owner-only production access
          └── safe migrations
                    │
                    ▼
          encrypted backup and restore
                    │
                    ├── remote storage, scheduling, upgrades
                    └── database storage for pending imports
                              │
                              ▼
                 production container and Cloudflare Worker
                              │
                              ▼
                 security controls and scoped drafts
                              │
                              ▼
                 accessibility, end-to-end verification
                              │
                              ▼
                       docs and spec review
```

## Task List

Detailed tasks are recorded in `tasks/todo.md`.

### Phase 1: Feasibility and dependencies

- [x] Task 1: Check Cloudflare compatibility and measure the heaviest operations
- [x] Task 2: Audit dependencies, resolve licence findings, and check for committed secrets

### Checkpoint: Feasibility

- [x] Cloudflare results identify supported, unsupported, and unverified operations
- [x] Dependency and secret findings are recorded
- [x] Existing tests and build pass

### Phase 2: Production access

- [ ] Task 3: Validate production configuration and configure authentication origins and passkeys
- [ ] Task 4: Restrict production registration and household invitations to the owner-only pilot

### Checkpoint: Production access

- [ ] Unsafe production configuration fails closed
- [ ] Only the configured owner can register in production
- [ ] Existing development sign-in and household tests pass

### Phase 3: Backup and recovery

- [ ] Task 5: Make PostgreSQL migrations transactional and hold migration locks on one connection
- [ ] Task 6: Create and verify encrypted database backups
- [ ] Task 7: Restore encrypted backups into a separate empty database
- [ ] Task 8: Add optional S3-compatible backup storage
- [ ] Task 9: Add daily scheduling, retention, and backup-before-upgrade
- [ ] Task 10: Show the owner a warning when backups fail or are overdue

### Checkpoint: Recovery

- [ ] A restored synthetic database preserves all records and allows password and TOTP sign-in
- [ ] Failed backups prevent upgrades, and failed restores leave the live database unchanged
- [ ] Retention never removes the last valid backup

### Phase 4: Cloud runtimes

- [ ] Task 11: Store pending production imports in PostgreSQL and expire abandoned files
- [ ] Task 12: Build and run the production container serving the web app and API
- [ ] Task 13: Connect Cloudflare Workers to PostgreSQL, authentication, and financial routes
- [ ] Task 14: Verify or document Cloudflare support for imports, reports, and webhooks

### Checkpoint: Cloud runtimes

- [ ] The production container serves the full app and preserves data after restart
- [ ] The local Cloudflare Worker runs every supported feature
- [ ] A backup restores successfully across the supported runtimes

### Phase 5: Security and privacy

- [ ] Task 15: Add access-control coverage across all API routes
- [ ] Task 16: Apply security headers, cache rules, and cross-origin protections on both runtimes
- [ ] Task 17: Add request-size limits and shared rate limits
- [ ] Task 18: Harden webhook delivery and add private structured request logs and generic errors
- [ ] Task 19: Scope local transaction drafts to the user and workspace
- [ ] Task 20: Review account export and deletion and document least-privilege database roles

### Checkpoint: Security

- [ ] Every API route is classified and tested for access control
- [ ] Both runtimes send the required security headers
- [ ] Drafts do not appear for another user or workspace

### Phase 6: Accessibility and completion

- [ ] Task 21: Audit and fix accessibility on sign-in, account, ledger, and import screens
- [ ] Task 22: Audit and fix accessibility on the remaining financial and collaboration screens
- [ ] Task 23: Run container, Worker, browser, and restore-drill verification
- [ ] Task 24: Update deployment, recovery, security, privacy, and architecture documentation
- [ ] Task 25: Review hardening against the spec and run all verification gates

### Checkpoint: Complete

- [ ] Spec success criteria 1–15 are met, with any Cloudflare limitations recorded
- [ ] Lint, typecheck, unit tests, build, format check, and e2e tests pass
- [ ] E5 is updated only after verification
- [ ] Ready for review

## Parallelization Opportunities

- Task 2 can run independently of Task 1.
- Task 4 follows Task 3. Recovery work in Tasks 5–10 can proceed independently of the authentication changes.
- Task 19 and the accessibility audits can proceed independently of most runtime work.
- Runtime integration follows storage and migration changes. Documentation follows verified behaviour.
- Implementation proceeds sequentially by default.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Cloudflare Free cannot run password hashing or other heavy operations | High | Measure first; keep security unchanged; recommend the container if Cloudflare falls short |
| Backup or restore loses financial data | High | Test on isolated synthetic databases; verify encrypted files; restore only into a new empty database |
| Existing local data is lost when changing storage | High | Leave development Compose intact; copy and verify pending files before removing originals |
| Sleeping hosts miss daily backups | High | Prepare an external scheduler and warn the owner after 36 hours without a successful backup |
| Backup storage incurs charges | Medium | Default to local storage; make remote storage optional; enforce a storage cap |
| Production restrictions break development tests | Medium | Apply owner-only restrictions only in production and test both modes |
| Worker bundle fails on Node-specific imports | High | Identify incompatible imports in Task 1 and isolate runtime-specific code |
| Dependency fixes break spreadsheet imports or reports | Medium | Use compatible updates and rerun import and report tests |
| Local tests are mistaken for hosted verification | Medium | Record hosted CPU and deployment checks as pending until the owner authorises deployment |

## Open Questions

None blocking.
