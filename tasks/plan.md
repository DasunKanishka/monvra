# Implementation Plan: foundation — V1

Source spec: `spec/SPEC-foundation.md`

## Overview

Build the runnable Monvra foundation: pnpm monorepo, host-independent domain package, Hono health API, Docker/PostgreSQL, Cloudflare config without deploying, design system, app shell, PWA shell, security foundations, AGPLv3 licence, and the docs that this module makes true. No auth, FX, ledger, or fake financial UI.

## Architecture Decisions

These follow the approved research architecture. They are implementation constraints for this module.

- pnpm workspaces keep frontend, API, domain, and adapters separate.
- `packages/domain` stays free of Cloudflare, D1, R2, Hono, and React imports.
- Local and Docker paths must work without a Cloudflare account.
- Cloud config targets a free Workers/Pages hostname. Deploy remains ask-first.
- The shell shows only foundation surfaces. Later modules stay hidden or unavailable.
- Licence is `AGPL-3.0-or-later`. Dependencies must be compatible. The app offers Corresponding Source to network users.
- Exact package versions are chosen at implementation after official-doc, licence, and maintenance checks, then pinned.

## Dependency Graph

```
root workspace, TypeScript, lint, test scripts
        │
        ├── packages/domain + import-boundary test
        │         │
        │         ▼
        │   apps/api health + env + error envelope
        │         │
        │         ├── packages/infra-db Postgres + Docker
        │         ├── packages/infra-db D1 plumbing + Wrangler config
        │         └── packages/infra-files local adapter
        │
        └── apps/web design tokens
                  │
                  ▼
            app shell + health status
                  │
                  ├── PWA shell
                  ├── security headers / CSP
                  └── AGPL source offer
                            │
                            ▼
                      docs, LICENSE, checklist
                            │
                            ▼
                      spec success-criteria review
```

## Task List

See `tasks/todo.md`.

### Phase 1: Workspace and API slice

- [x] Task 1: Create the pnpm workspace and quality scripts
- [x] Task 2: Add the host-independent domain package
- [x] Task 3: Add the Hono health API

### Checkpoint: API slice

- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed
- [x] `GET /health` returns JSON
- [x] Domain package has no host imports

### Phase 2: Persistence and local runtime

- [x] Task 4: Add PostgreSQL adapter, migration plumbing, and Docker Compose
- [x] Task 5: Add D1 adapter plumbing, files adapter, and Cloudflare config

### Checkpoint: Local runtime

- [x] Docker Compose starts API and PostgreSQL without Cloudflare
- [x] Wrangler config exists and does not enable paid plans
- [x] Review with human before UI work

### Phase 3: Design system and shell

- [x] Task 6: Build design tokens, themes, and base components
- [x] Task 7: Build the app shell and honest empty states
- [x] Task 8: Add PWA shell, security headers, and AGPL source offer

### Checkpoint: Shell

- [x] Shell is responsive, keyboard-operable, and free of fake figures
- [x] Light and dark themes work
- [x] Source offer is visible

### Phase 4: Docs and review

- [x] Task 9: Add LICENSE and repository docs
- [x] Task 10: Add deployment, security, privacy drafts, and feature checklist
- [x] Task 11: Review foundation against the spec

### Checkpoint: Complete

- [x] Spec success criteria 1–17 are met
- [x] No identity, ledger, or paid service was added
- [x] Ready for review

## Parallelization Opportunities

- After Task 3, Task 4 and Task 5 can proceed independently if needed.
- Task 6 can start after Task 1, but Task 7 depends on Task 3 and Task 6.
- Tasks 9 and 10 can proceed after the runtime and shell exist.
- Do not parallelize migration plumbing with adapter work that changes the same package.

## Risks and Mitigations

| Risk                                                 | Impact | Mitigation                                                                             |
| ---------------------------------------------------- | ------ | -------------------------------------------------------------------------------------- |
| Dependency licence incompatible with AGPLv3          | High   | Check licence before adding; reject unclear licences                                   |
| Drizzle D1 or Postgres support differs from research | High   | Confirm against current official docs at implementation; keep adapters behind the port |
| Cloudflare or local Node API entrypoints diverge     | Medium | One Hono app, two host adapters                                                        |
| Design system becomes a fake dashboard               | High   | Empty/unavailable states only; no sample balances                                      |
| Accidental Cloudflare account or paid setting        | High   | Config only; ask first before deploy or account creation                               |
| Brand files leak into git                            | Medium | Keep `resources/` ignored; copy only needed logo assets                                |
| AGPL source offer omitted                            | High   | Treat source offer as a success criterion                                              |

## Open Questions

None blocking. Licence is `AGPL-3.0-or-later`.
