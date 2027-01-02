# Contributing

Monvra is developed spec-first. Read `docs/intent/monvra.md`, `spec/capability-map.md`, and the module spec before changing behaviour.

## Setup

```bash
pnpm install
cp .env.example .env.local
```

Fill `.env.local` on your machine. Do not commit `.env`, `.env.local`, `.env.development`, or `resources/`.

Install [gitleaks](https://github.com/gitleaks/gitleaks#installing) (macOS: `brew install gitleaks`). `pnpm install` points Git at `.githooks/`, where the pre-commit hook scans staged changes for secrets and refuses to commit without the scanner. The same scan runs on every commit in CI.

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
- Do not commit a secret-shaped value, even a made-up one in a test. Generate it when the test runs, for example `randomBytes(32).toString('hex')`. Scanners cannot tell a look-alike from a leak.
- Use reserved names such as `example.com` for hostnames and email addresses in tests and documentation.
- Do not add fake balances, fake charts, or sample data to a real workspace.
- Hide unfinished modules or mark them unavailable.
- Do not add a paid service as a requirement. Degrade, wait, or use a user-supplied key.
- Check dependency licences before adding a package. Application dependencies must be compatible with `AGPL-3.0-or-later`.
- Do not create Cloudflare or other hosted accounts, deploy, or enable paid settings unless the product owner authorises it.

## Licence

Monvra is licensed under `AGPL-3.0-or-later`, and a merged contribution is released under the same licence.

Contributions from anyone other than the maintainer also need a signed contributor licence agreement: `docs/legal/CONTRIBUTOR-LICENSE-AGREEMENT.md`. You keep the copyright in your work. The agreement lets the maintainer license it under other terms as well, which keeps commercial licensing possible.

The agreement is a draft awaiting legal review. Until it is final, outside pull requests are welcome for discussion but are not merged.

The licence does not cover the Monvra name and logo. See `TRADEMARKS.md`.
