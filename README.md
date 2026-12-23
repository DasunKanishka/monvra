# Monvra

Monvra is a personal financial intelligence platform for Sri Lanka. This repository currently contains the approved research baseline and the runnable foundation: workspace, domain boundary, health API, Docker/PostgreSQL, Cloudflare config, design-system shell, PWA shell, and AGPL source offer.

The foundation does not include registration, login, FX rates, the ledger, imports, budgets, or reports. Those modules stay unavailable in the shell. The UI does not invent balances, transactions, or charts.

Licence: `AGPL-3.0-or-later`. Network users can obtain the Corresponding Source from the running app and from this repository.

## Requirements

- Node.js 22.12 or later
- pnpm 10
- Docker, for the Compose path

A Cloudflare account is not required for local development. Creating an account, deploying, buying a domain, or enabling a paid plan is ask-first.

## Quick start

```bash
pnpm install
```

Copy `.env.example` to a gitignored local file and fill in values on this machine only:

```bash
cp .env.example .env.local
```

`.env.example` contains keys only. Do not put values in it. The Node API loads `.env.development` and then `.env.local`. Existing process environment variables win. Docker Compose injects its own environment and does not read those local files.

Example local values:

```bash
MONVRA_ENV=development
PORT=8787
DATABASE_URL=postgres://monvra:monvra@127.0.0.1:5432/monvra
```

Start PostgreSQL and the API with Compose, then the web app:

```bash
docker compose up --build
pnpm --filter @monvra/web dev
```

Or start the API and web app together after PostgreSQL is reachable:

```bash
pnpm dev
```

- Web app: `http://127.0.0.1:5173/`
- API health: `http://127.0.0.1:8787/health`

`GET /health` returns `{ "ok": true, "service": "monvra-api", "persistence": "up" | "down" }`.

The Vite preview server keeps `script-src 'self'`. The local Vite development server also allows the React Refresh inline preamble and the HMR websocket on `127.0.0.1:5173`.

## Commands

| Command                         | Purpose                                |
| ------------------------------- | -------------------------------------- |
| `pnpm install`                  | Install workspace dependencies         |
| `pnpm dev`                      | Start the local web app and API        |
| `pnpm --filter @monvra/web dev` | Start the Vite app                     |
| `pnpm --filter @monvra/api dev` | Start the Node API                     |
| `pnpm build`                    | Typecheck and build workspace packages |
| `pnpm lint`                     | ESLint                                 |
| `pnpm format:check`             | Prettier check                         |
| `pnpm typecheck`                | TypeScript                             |
| `pnpm test`                     | Unit and component tests               |
| `pnpm test:e2e`                 | Playwright shell tests                 |
| `docker compose up --build`     | API and PostgreSQL                     |
| `docker compose down`           | Stop Compose                           |

## Architecture

- `apps/web` — React, Vite, Tailwind CSS v4, PWA shell
- `apps/api` — Hono API for Node and Cloudflare Workers
- `packages/domain` — host-independent money and persistence ports
- `packages/infra-db` — PostgreSQL and D1 adapters, foundation migrations
- `packages/infra-files` — filesystem and R2 adapters
- `packages/config` — shared TypeScript config

`packages/domain` must not import Cloudflare, D1, R2, Hono, or React.

Foundation migrations create only `schema_migrations`. Ledger tables belong to the `ledger` module.

Default locale is International English. Default timezone is `Asia/Colombo`. Default currency is `LKR`. Those user preferences are applied in `identity`.

Design tokens follow the local brand files in gitignored `resources/`. Logo SVGs used by the app live in `apps/web/public/brand/`. Brass is decorative: it does not meet WCAG text or focus contrast on cream.

The foundation UI uses shadcn-style Button and Input primitives with those tokens. The shadcn CLI registry was not added. Motion was licence-checked as MIT and is unused because the shell does not need animation.

Drizzle remains preferred from research. Foundation persistence uses `pg` and a thin D1 adapter. Drizzle is not on the 1.0 release candidate in this module.

## Deployment and docs

- Docker: `docs/deployment/DOCKER-DEPLOYMENT.md`
- Cloud config, not deployed: `docs/deployment/CLOUD-DEPLOYMENT.md`
- Backup notes: `docs/deployment/BACKUP-AND-RECOVERY.md`
- Security model: `docs/security/SECURITY-MODEL.md`
- Privacy draft: `docs/security/PRIVACY-AND-COMPLIANCE.md`
- Feature status: `docs/FEATURE-CHECKLIST.md`

Pilot hosting is intended to stay within current free allowances. Free-tier terms can change. This is not a production launch.

## Contributing

See `CONTRIBUTING.md`. Report security issues through `SECURITY.md`.

## Source offer

Monvra is free software under the GNU Affero General Public License. If you use a deployed copy over a network, the app must offer the Corresponding Source at no charge. The foundation shell links to `https://github.com/DasunKanishka/monvra`.
