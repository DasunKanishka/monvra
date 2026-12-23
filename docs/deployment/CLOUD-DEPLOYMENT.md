# Cloud deployment

Status: config only. No Cloudflare account has been created, and nothing in this repository has been deployed.

Local development does not need Cloudflare. Creating an account, deploying, buying a domain, or enabling a paid plan remains ask-first.

## Intended host

The V1 cloud pilot targets Cloudflare Free:

- Worker API from `apps/api/src/worker.ts`
- Static assets from `apps/web/dist`
- D1 binding `DB`
- R2 binding `FILES`
- Free hostname on `*.workers.dev`

`wrangler.jsonc` sets `workers_dev: true`. It does not set a custom domain, Workers Paid, or pay-as-you-go. The D1 `database_id` is the placeholder `00000000-0000-0000-0000-000000000000` until a real database is created after authorisation.

Official references, retrieved 2026-12-23:

- Static assets: https://developers.cloudflare.com/workers/static-assets/
- Asset bindings: https://developers.cloudflare.com/workers/static-assets/binding/
- D1 create: https://developers.cloudflare.com/d1/get-started/
- D1 migrations: https://developers.cloudflare.com/d1/reference/migrations/
- Wrangler deploy: https://developers.cloudflare.com/workers/wrangler/commands/workers/

## Free-tier limits

These limits were verified on 2026-12-22 in `docs/research/FREE-INFRASTRUCTURE.md`. Terms can change. There is no free-tier SLA.

- Workers Free: 100,000 requests/day, 10 ms CPU per invocation
- D1 Free: 500 MB per database, 7-day Time Travel
- R2 Free: 10 GB-month storage
- Static asset requests on the free plan were documented as free and unlimited

Quota-bound zero-cost operation is not production-grade reliability and not unlimited scale.

## Commands that stay unused until authorised

```bash
pnpm --filter @monvra/web build
npx wrangler d1 create monvra
npx wrangler d1 migrations apply monvra
npx wrangler deploy
```

Replace the placeholder D1 id with the id returned by `wrangler d1 create` before any remote migrate or deploy. Do not run these commands without explicit authorisation.

## What this config does not do

- It does not create accounts or buckets.
- It does not serve the Vite development server. Cloud hosting uses the production web build.
- It does not claim offline ledger sync.
- It does not deploy identity or Turnstile. Identity dogfood stays on the local and Docker path. Workers Free CPU may be too small for honest `scrypt` verification. Hashing is not weakened to fit that cap.
- Cron belongs to a later module.
