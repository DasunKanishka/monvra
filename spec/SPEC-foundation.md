# Spec: foundation — V1

Status: approved  
Approved: 2026-12-22  
Module: `foundation`  
Depends on: `research`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`

## Assumptions

1. The approved capability map splits the product brief's Phase 1. This module owns repo structure, design system, app shell, Docker, deploy config, and security foundations. Registration, login, sessions, 2FA, recovery, profile, locale, and currency preferences belong to `identity`. Ledger schema, accounts, and journals belong to `ledger`. Currency rate history belongs to `fx`.
2. Chosen V1 stack from research stands: TypeScript monorepo, React + Vite, Tailwind CSS v4, shadcn/ui, Hono REST, Zod, Drizzle pending implementation-time D1/Postgres confirmation, Cloudflare Free for the cloud pilot, Docker + PostgreSQL for self-hosting.
3. Package manager is pnpm workspaces. Exact dependency versions are chosen at implementation after licence, maintenance, and runtime checks, then pinned in the lockfile.
4. The app can be developed and run locally without a Cloudflare account. Cloud deploy config is written in this module. Creating a Cloudflare account, deploying, or enabling any paid setting remains ask-first.
5. `resources/` stays gitignored. Brand source files may be read locally to implement the design system. Required logo assets may be copied into the app. Brand PDFs are not committed.
6. Default locale is International English. Strings are prepared for later translation. Default timezone `Asia/Colombo` and currency `LKR` are configuration defaults documented here and applied to user records in `identity`.
7. Pilot recurring cost stays USD 0 / LKR 0. 31/12/2026 is a progress checkpoint, not a launch date.
8. Unfinished modules are hidden or shown as unavailable. The shell never displays fake balances, fake charts, or dead controls presented as working finance features.
9. The project licence is GNU Affero General Public License version 3 or later. SPDX identifier: `AGPL-3.0-or-later`. Source: https://spdx.org/licenses/AGPL-3.0-or-later.html and the AGPLv3 text, retrieved 2026-12-22.
10. AGPLv3 section 13 requires that modified versions supporting remote network interaction prominently offer Corresponding Source to those users at no charge. Foundation includes a visible source offer. This is a licence requirement, not a substitute for legal review.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Create the runnable Monvra foundation that later modules can build on without rewriting hosting, UI, or security basics.

The user of this module is the product owner, developing locally first. Success means a premium, accessible app shell and a portable API/runtime exist; the financial domain package boundary is real; Docker self-hosting works; Cloudflare deploy config exists without requiring a custom domain; and no identity, ledger, or fake-dashboard behaviour is pretended to be complete.

## Tech Stack

Accepted from research, confirmed again at implementation against current official docs:

- Monorepo: pnpm workspaces, TypeScript strict
- Frontend: React, Vite, Tailwind CSS v4, shadcn/ui, PWA shell, Motion (`https://motion.dev/`) after licence check
- API: Hono, REST, Zod
- Persistence plumbing: Drizzle preferred; D1 adapter for cloud, PostgreSQL adapter for Docker/local
- Files plumbing: R2 adapter interface plus local filesystem adapter
- Quality: ESLint, Prettier, Vitest, React Testing Library, Playwright
- Runtime targets: local Node for Docker/dev API as needed; Cloudflare Workers for the cloud API

No paid SaaS, trial-only service, or mandatory custom domain.

Application dependencies must be compatible with `AGPL-3.0-or-later`. A dependency with an unclear or incompatible licence is not added.

Charting, PDF, and XLSX libraries are not selected in this module.

## Commands

These commands become real when the scaffold lands. Until then they are the required interface:

```
Install:          pnpm install
Dev:              pnpm dev
Dev UI:           pnpm --filter @monvra/web dev
Dev API:          pnpm --filter @monvra/api dev
Build:            pnpm build
Lint:             pnpm lint
Format check:     pnpm format:check
Typecheck:        pnpm typecheck
Unit tests:       pnpm test
E2E tests:        pnpm test:e2e
Docker up:        docker compose up --build
Docker down:      docker compose down
Local health:     curl -sS http://127.0.0.1:8787/health
```

`pnpm dev` starts the local web app and API together. Cloud deploy commands are documented but not run without authorisation.

## Project Structure

```
apps/web/                         → React PWA shell and design-system surfaces
apps/api/                         → Hono API entry for Workers and Docker
packages/domain/                  → Host-independent domain primitives and ports
packages/ui/                      → Shared UI primitives if the web app needs a package boundary
packages/config/                  → Shared TS, ESLint, and env schema
packages/infra-db/                → D1 and Postgres adapters, migration runner
packages/infra-files/             → R2 and filesystem adapters
docs/deployment/CLOUD-DEPLOYMENT.md
docs/deployment/DOCKER-DEPLOYMENT.md
docs/deployment/BACKUP-AND-RECOVERY.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
docs/FEATURE-CHECKLIST.md
README.md
CONTRIBUTING.md
CHANGELOG.md
SECURITY.md
LICENSE                           → GNU AGPLv3 text, SPDX AGPL-3.0-or-later
wrangler.toml or wrangler.jsonc   → cloud config, free subdomain, no paid flags
docker-compose.yml
.env.example
```

`packages/domain` must not import Cloudflare, D1, R2, Hono, or React types.

Ledger, budget, import, and reporting packages may be stubbed only as empty workspace boundaries if needed for the monorepo layout. They must not contain fake financial behaviour.

## Code Style

Strict TypeScript. Named exports. Explicit error returns or thrown typed errors at the API boundary. Money types are not introduced as floats.

```ts
export type CurrencyCode = string & { readonly __brand: 'CurrencyCode' };

export type HealthStatus = {
    ok: true;
    service: 'monvra-api';
    persistence: 'up' | 'down';
};

export function jsonError(
    code: string,
    message: string,
    status: number
): Response {
    return Response.json({ error: { code, message } }, { status });
}
```

Rules:

- No `any` without an explicit, reviewed exception
- Validate env and HTTP input with Zod
- UI copy is calm, specific, and free of fake figures
- CSS uses design tokens, not one-off hex values in feature components
- Logs are structured and redact secrets

## Testing Strategy

- Unit: env parsing, health handler, log redaction, domain package import boundary
- Component: app shell navigation, theme toggle, empty/error/loading states
- E2E: shell loads on desktop and a mobile viewport; keyboard can reach primary nav and theme control; no finance figures appear
- Accessibility: axe or equivalent on the shell; WCAG 2.2 AA is the target
- Boundary: a test fails if `packages/domain` imports Cloudflare or Hono modules
- Docker: documented compose path brings up Postgres and the API health check

Do not claim a check passed unless it was run.

Coverage threshold is not invented here. Foundation requires the listed tests to exist and pass.

## Boundaries

- Always: keep `resources/` gitignored; pin dependencies after licence and maintenance checks; keep domain code host-independent; hide unfinished modules; use real empty/unavailable states; fail closed on missing required env; document free-tier limits; ship `LICENSE` as AGPLv3; provide a prominent Corresponding Source offer for network users; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: creating Cloudflare, GitHub, or other hosted accounts; deploying; buying a domain; enabling paid plans or pay-as-you-go; adding a dependency whose licence is unclear; committing logo files if ownership is uncertain; changing the licence away from `AGPL-3.0-or-later`
- Never: implement auth, ledger posting, imports, or budgets in this module; show fake financial data; mix sample data into a real workspace; require a custom domain; introduce paid infrastructure; log secrets; claim production deploy without authorisation; mark later-module features complete; add an AGPL-incompatible application dependency

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed from a clean checkout after dependencies are installed.
2. The monorepo contains the web app, API, host-independent domain package, and infrastructure adapter packages described above.
3. `packages/domain` has no Cloudflare, D1, R2, Hono, or React imports, verified by test or lint boundary.
4. Local `pnpm dev` serves the app shell and `GET /health` returns a JSON health payload.
5. The shell uses the design system: tokens, typography, light and dark themes, buttons, inputs, navigation, loading, empty, and error states.
6. The shell is responsive and keyboard-operable. Primary views meet WCAG 2.2 AA contrast and labelling for the controls that exist.
7. Navigation does not present unfinished modules as working finance features. No fake balances, transactions, or charts appear.
8. PWA manifest and service worker provide an installable shell. Offline ledger sync is not claimed.
9. Security foundations exist: security headers, CSP suitable for the Vite app, input validation at the API boundary, `.env.example`, and logs that redact tokens and credentials.
10. Docker Compose runs the API and PostgreSQL locally without Cloudflare.
11. D1 and Postgres migration plumbing exists. This module does not create the ledger schema.
12. Cloudflare Worker/static-asset config targets a free `*.workers.dev` or `*.pages.dev` hostname. No paid plan or custom domain is required.
13. README, CONTRIBUTING, CHANGELOG, SECURITY, LICENSE, feature checklist, Docker deployment, cloud deployment, backup notes, security model, and privacy/compliance drafts exist. Privacy and terms drafts are marked for legal review and are not launch clearance.
14. `LICENSE` contains the GNU AGPLv3 text. Package metadata uses `AGPL-3.0-or-later`.
15. The running app prominently offers Corresponding Source to network users, as required by AGPLv3 section 13.
16. `resources/` remains gitignored.
17. No mandatory paid service is added. Application dependencies are AGPL-3.0-compatible.

## Out of Scope (Deferred)

- Registration, login, sessions, 2FA, recovery, profile, locale and currency preference UI — `identity`
- Currency catalogue, manual FX rates, and conversion snapshots — `fx`
- Accounts, journals, transactions, reconciliation, audit — `ledger`
- Statement import/export — `import-export`
- Budgets, forecasts, investments, business, intelligence, reports, household, public API — later modules
- Production Cloudflare deploy and account creation — after explicit authorisation
- Independent production backups beyond documented local dump/restore notes — `hardening` completes tested recovery
- Charting, PDF, and XLSX library selection — `reporting` or the module that first needs them
- Public launch, custom domain, paid email, paid AI, paid market data
- Automated bank aggregation and general asset & liability tracking

## Open Questions

None blocking. Licence is `AGPL-3.0-or-later`.
