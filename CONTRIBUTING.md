# Contributing

Monvra is developed spec-first. Read `docs/intent/monvra.md`, `spec/capability-map.md`, and the module spec before changing behaviour.

## Setup

```bash
pnpm install
cp .env.example .env.local
```

Fill `.env.local` on your machine. Do not commit `.env`, `.env.local`, `.env.development`, or `resources/`.

## Quality bar

Before proposing a change, run:

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

UI changes also need `pnpm test:e2e`.

## Rules

- Keep `packages/domain` free of Cloudflare, D1, R2, Hono, and React imports.
- Store money as integer minor units.
- Do not add fake balances, fake charts, or sample data to a real workspace.
- Hide unfinished modules or mark them unavailable.
- Do not add a paid service as a requirement. Degrade, wait, or use a user-supplied key.
- Check dependency licences before adding a package. Application dependencies must be compatible with `AGPL-3.0-or-later`.
- Do not create Cloudflare or other hosted accounts, deploy, or enable paid settings unless the product owner authorises it.

## Licence

Contributions are accepted under `AGPL-3.0-or-later`. By contributing, you agree that your work is licensed the same way.
