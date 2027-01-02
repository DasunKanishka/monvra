# Free Infrastructure

Status: researched  
Module: `research`  
Spec: `spec/SPEC-research.md`  
Retrieved: 2026-12-22

## Current deployment comparison — 2026-12-26

The current deployment preparation uses PostgreSQL for both Docker and Cloudflare Workers. The Docker container is recommended for the pilot. The earlier research below is retained as the basis for the original architecture; its D1 and R2 recommendations are superseded by [ADR-009](../architecture/ARCHITECTURE-DECISIONS.md#adr-009-postgresql-for-portable-containers-and-cloudflare-workers).

| Candidate | Current free allowance | Limitations | Source |
| --- | --- | --- | --- |
| Cloudflare Workers Free | 100,000 requests/day; 10 ms CPU/request; 128 MB memory; 50 subrequests/request | Actual Budget migration unsupported; local authentication and reporting measurements exceeded CPU allowance; hosted checks pending | [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Neon Free PostgreSQL | 100 projects; 100 CU-hours/project/month; 1 GB storage/project; 5 GB egress/project/month | Suspends after 5 minutes; up to 6 hours of restore history; independent encrypted backups required | [Neon plans](https://neon.com/docs/introduction/plans) |
| Render Free web service | 750 instance hours/workspace/month; free hostname and HTTPS | Sleeps after 15 minutes; local files lost on restart; Render Free PostgreSQL expires after 30 days | [Render Free](https://render.com/docs/free) |
| Oracle Cloud Always Free | Up to two AMD micro instances or Ampere A1 equivalent to 2 OCPUs and 12 GB; 200 GB block storage | Idle instances may be reclaimed; capacity depends on region | [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) |

These limits were retrieved from the linked official documentation on 2026-12-26 and can change. For a zero-cost container deployment, use persistent self-hosted PostgreSQL or Neon Free, and keep encrypted backups outside the application host. Copying encrypted backups to the owner's own computer avoids requiring a paid backup service.

## Research standard

Sources are preferred in this order:

1. Official product documentation
2. Official API documentation
3. Official pricing and terms of service
4. Government and regulatory publications
5. Official financial institution documentation
6. Official open-source repositories
7. Package documentation and release histories
8. Reliable technical publications
9. Developer communities and practical implementation discussions

Each important conclusion records source, retrieval date, whether the source is current, pricing and licensing, limitations, alternatives, and whether the conclusion is **verified** or **uncertain**.

Never claim that a solution is permanently free when the provider can change its free-tier terms. Distinguish:

- Zero-cost operation within current provider quotas
- Production-grade reliability
- Unlimited scalability

No provider below offered an SLA on the free tier in the pages reviewed. Free-tier terms can change.

## Comparison summary

| Candidate                                    | Zero-cost within current quotas   | Commercial use on free plan             | Main limit for Monvra                                         | Recommendation input                 |
| -------------------------------------------- | --------------------------------- | --------------------------------------- | ------------------------------------------------------------- | ------------------------------------ |
| Cloudflare Workers + static assets + D1 + R2 | yes, within quotas                | no personal-only restriction found      | 10 ms CPU, D1 500 MB/db, 7-day Time Travel, 100k requests/day | strongest primary candidate          |
| Neon Free Postgres                           | yes, within quotas                | not fully verified in this pass         | compute suspends; 1 GB/project; scale-to-zero                 | viable database alternative          |
| Supabase Free                                | yes, within quotas                | not fully verified in this pass         | 500 MB DB, pause after 1 week inactivity, no free backups     | weaker for a trusted financial pilot |
| Vercel Hobby                                 | yes, within quotas                | no; Hobby is personal or non-commercial | commercial pilot is outside Hobby terms                       | reject for the Monvra pilot          |
| Netlify Free                                 | yes, 300 credits/month hard limit | yes, per Netlify FAQ                    | sites pause when credits are exhausted                        | possible static/hosting alternative  |

Final selection belongs in `docs/architecture/ARCHITECTURE-DECISIONS.md`. This document records evidence only.

## Cloudflare

### Workers Free

- Source: https://developers.cloudflare.com/workers/platform/pricing/ and https://developers.cloudflare.com/workers/platform/limits/
- Retrieved: 2026-12-22
- Status: verified
- Cost: Workers Free is $0. Paid Workers starts at $5/month.
- Usage: 100,000 requests/day across Worker scripts, reset midnight UTC. 10 ms CPU per invocation. 128 MB memory. 50 subrequests per request. 5 Cron Triggers per account. Static asset requests are free and unlimited.
- Exhaustion: exceeding the daily request limit returns Error 1027. CPU exhaustion terminates the invocation.
- Commercial use: Cloudflare Self-Serve Subscription Agreement, https://www.cloudflare.com/terms-update/, retrieved 2026-12-22, does not contain a Vercel-style personal-only clause for Free Services. It does prohibit processing credit-card information on properties receiving Free Services, and Cloudflare may terminate Free Services at its discretion. Status: verified for the absence of a personal-only Hobby-style restriction; terms can change.
- Reliability: no free-tier SLA was found.
- Exit strategy: Workers code can be adapted; D1/R2 bindings are Cloudflare-specific and need adapters.

### Pages / Workers static assets

- Source: https://developers.cloudflare.com/pages/functions/pricing/ and https://developers.cloudflare.com/pages/platform/limits/
- Retrieved: 2026-12-22
- Status: verified
- Static asset requests are free and unlimited on free and paid plans.
- Pages Free: 500 builds/month, 20,000 files/site, 25 MiB per file.
- Functions count toward the Workers Free request quota.
- Free subdomain: `*.pages.dev` or `*.workers.dev`. Custom domain is optional.

### D1

- Source: https://developers.cloudflare.com/d1/platform/pricing/ and https://developers.cloudflare.com/d1/platform/limits/
- Retrieved: 2026-12-22
- Status: verified
- Free: 5 million rows read/day, 100,000 rows written/day, 5 GB storage per account, 10 databases, 500 MB maximum database size, 50 queries per Worker invocation.
- Exhaustion: when daily read/write limits are hit, D1 returns errors and queries stop. Storage over the included limit requires deleting data. The pricing FAQ says the Free plan will always include the ability to prototype and experiment with D1; that is not a permanence guarantee for production quotas.
- Time Travel: 7 days on Free, 30 days on Paid. Always on. Restore overwrites in place. Source: https://developers.cloudflare.com/d1/reference/time-travel/
- Transactions: D1 rejects `BEGIN`/`COMMIT`/`ROLLBACK`. Atomic multi-statement writes use `env.DB.batch()`, which runs in one SQLite transaction. Source: https://developers.cloudflare.com/d1/worker-api/d1-database/ and https://developers.cloudflare.com/d1/sql-api/sql-statements/
- Limitation: 500 MB per database and 7-day recovery are not bank-grade durability. Independent exports are required.
- Single-threaded database: throughput depends on query duration. Ledger writes must be batched and indexed.

### R2

- Source: https://developers.cloudflare.com/workers/platform/pricing/
- Retrieved: 2026-12-22
- Status: verified
- Free: 10 GB-month storage, 1 million Class A operations, 10 million Class B operations, free egress.
- Paid Standard storage is listed as increasing to $0.0185/GB-month on 1 January 2027. Free allowances remain the relevant pilot constraint.
- Use: temporary statement imports and generated reports, with a local filesystem adapter for self-hosting.

### Turnstile

- Source: https://developers.cloudflare.com/turnstile/plans/
- Retrieved: 2026-12-22
- Status: verified
- Free plan: $0, up to 20 widgets, unlimited challenges, 10 hostnames per widget.
- Suitable for bot protection on registration and login.

### Cron

- Source: https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/configuration/cron-triggers/
- Retrieved: 2026-12-22
- Status: verified
- Free: 5 Cron Triggers per account, 10 ms CPU, 15 minute duration.
- Heavy jobs such as Monte Carlo must not run inside a 10 ms Worker cron. Prefer browser-side simulation.

### Cost protection

- Workers spending limits can reject invocations after a threshold. Source: Workers limits page.
- Do not enable Workers Paid, R2 paid overage, or any pay-as-you-go setting without explicit authorisation.
- Free subdomain is sufficient for the initial deployment.

## Neon Free

- Source: https://neon.com/faqs/free-plan-limits-and-quotas and https://neon.com/pricing
- Retrieved: 2026-12-22
- Status: verified for quotas
- Cost: $0/month, no credit card, described as permanent rather than a trial.
- Quotas: 100 projects, 100 CU-hours per project per month, 1 GB storage per project, 5 GB egress per project, scale to zero after 5 minutes.
- Exhaustion: compute suspends until the next billing period; storage-increasing writes fail. Data is not deleted. Neon says it does not bill overages on Free.
- Restore history: 6 hours on Free. Manual snapshots: 1.
- Limitation: 6-hour restore history is weaker than D1's 7-day Time Travel, and independent backups remain required.
- Commercial use: not re-verified from Neon terms in this pass. Status: uncertain.

## Supabase Free

- Source: https://supabase.com/pricing
- Retrieved: 2026-12-22
- Status: verified for quotas
- Cost: $0/month.
- Quotas: 2 active projects, 500 MB database, 5 GB egress, 1 GB file storage, 50,000 MAUs.
- Pause: free projects pause after 1 week of inactivity.
- Backups: automatic backups and PITR are not included on Free.
- Limitation: pause-after-inactivity and no free backups are poor fits for a trusted financial pilot.
- Commercial use: not re-verified from Supabase terms in this pass. Status: uncertain.

## Vercel Hobby

- Source: https://vercel.com/docs/plans/hobby and https://vercel.com/legal/terms
- Retrieved: 2026-12-22
- Status: verified
- Hobby is free, with monthly usage caps.
- Terms section 4, last updated 19 October 2026: Hobby may be used only for personal or non-commercial use. Vercel may disable Hobby deployments without notice.
- Conclusion: Vercel Hobby is not acceptable for the Monvra pilot, which is intended to become a commercial product and will hold real financial data for more than a purely personal experiment once the circle is invited. Even a personal-only reading is a poor fit for a later commercial product.
- Pro is paid and is out of scope.

## Netlify Free

- Source: https://www.netlify.com/pricing/ and https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/
- Retrieved: 2026-12-22
- Status: verified for credits; commercial-use FAQ from https://www.netlify.com/solutions/web-applications/
- Cost: $0, 300 credits/month, hard limit, no auto-recharge.
- Exhaustion: projects pause and visitors see "Site not available".
- Credit costs include 15 credits per production deploy, 20 credits per GB bandwidth, 2 credits per 10,000 web requests, 10 credits per GB-hour compute.
- Commercial use: Netlify FAQ says the Free plan has no restriction on commercial use within the credit limit.
- Limitation: 300 credits can pause the site. A finance app with regular deploys and API traffic can exhaust this faster than Cloudflare static assets.

## Authentication

### Better Auth

- Source: https://better-auth.com/docs/guides/cloudflare and https://better-auth.com/docs/concepts/database
- Retrieved: 2026-12-22
- Status: verified for Cloudflare guidance; D1 adapter details need implementation-time confirmation
- Finding: Better Auth documents a Cloudflare Workers guide, including `nodejs_compat`, secrets, and `CF-Connecting-IP` for rate limiting.
- Database docs list Cloudflare D1 among supported/community Kysely dialects and document programmatic migrations for Workers.
- Limitation: Workers cannot keep a pooled Postgres client at module scope. Use D1 or an HTTP driver.
- Clerk is a hosted paid-capable service and is not a zero-cost default.
- Passkeys, TOTP, and recovery still need feature-level verification during `identity` specification.

## Email

### Resend Free

- Source: https://resend.com/pricing and https://resend.com/docs/knowledge-base/account-quotas-and-limits
- Retrieved: 2026-12-22
- Status: verified
- Free: 100 emails/day, 3,000 emails/month, 3 custom domains. Free-forever, not a trial.
- Production access: Resend says free accounts have immediate production access.
- Domain constraint: https://resend.com/docs/knowledge-base/403-error-resend-dev-domain
- Finding: `resend.dev` can send only to the Resend account owner's email. Sending to other users requires a verified custom domain.
- Product implication: password reset, email verification, and household invitations cannot rely on Resend until a sending domain exists. A custom domain is optional for hosting and still operationally necessary for outbound mail to other people.
- Overages: paid plans can enable pay-as-you-go. The Free plan must not enable paid overages. Quota exhaustion returns HTTP 429 and does not queue mail.
- Fallback until a domain is authorised: document the limitation; keep recovery possible through already-authenticated sessions, TOTP backup codes, and operator-assisted recovery that does not require sending mail to third parties. Do not silently skip secure recovery.

### Cloudflare Email Service

- Source: https://developers.cloudflare.com/email-service/get-started/send-emails/, https://developers.cloudflare.com/email-service/platform/pricing/, https://developers.cloudflare.com/email-service/configuration/domains/, and https://developers.cloudflare.com/changelog/post/2026-11-24-email-sending-workers-free/
- Retrieved: 2026-12-28
- Status: verified, except where marked as inference
- Domain constraint: "You must be using Cloudflare DNS to use Email Service." Onboarding means choosing a domain from the Cloudflare account; Cloudflare then adds MX, SPF, and DKIM records under `cf-bounce.<DOMAIN>` and a DMARC record on `_dmarc.<DOMAIN>`.
- Free subdomain: `workers.dev` is a Cloudflare-managed zone. Source: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/. Inference, not a quoted statement: a `*.workers.dev` hostname is not a domain in the account, so it cannot be onboarded as a sending domain. `*.pages.dev` hostnames are likewise provisioned by Cloudflare, so the same inference applies. Source: https://developers.cloudflare.com/pages/configuration/custom-domains/. Monvra deploys as a Worker, so only `workers.dev` matters here.
- Workers Free: Email Sending is available since 2026-11-24, and sends only to verified destination addresses in the account. "Sending to any other recipient requires the Workers Paid plan."
- Workers Paid: 3,000 outbound emails included per month, then $0.35 per 1,000.
- Finding: Cloudflare Email Service is not a zero-cost path for mail to other users. It needs an owned domain on Cloudflare DNS, and a paid plan to reach recipients who are not verified in the account.
- Product implication: the Resend finding above is unchanged. Password reset, email verification, and household invitations to other people still need an owned sending domain.

## FX and market data

- CBSL publishes indicative LKR rates. Redistribution licence is uncertain. See ecosystem research.
- CSE data is licensed and monetized. No free redistribution right was found.
- V1 fallback: manual rates and manual or CSV prices, with source and effective date stored on every converted or valued amount.
- Any later free FX API must be checked for LKR coverage, commercial use, and redistribution rights before adoption.

## AI

- Paid model APIs are out of scope for recurring infrastructure cost.
- Browser-side or local models may be evaluated later for licence, size, and commercial use.
- Default V1 path: deterministic insights, user rules, and a pluggable provider interface that can accept a user-supplied key. Never send financial records to an external model without explicit consent.
- Status: FEASIBLE as a product constraint; no free generative provider was verified in this pass.

## CI/CD, monitoring, backups

- GitHub Actions free minutes for a private or public repository were not re-verified in this pass. Status: uncertain until GitHub's current billing page is fetched.
- Cloudflare provides request and error visibility in the dashboard; a free uptime SLA was not found.
- D1 Time Travel is 7 days on Free and is not an independent backup. Required fallback: scheduled export of the database to R2 or a user-controlled download, plus Docker/local backup for self-hosting.
- Monitoring must not log transaction descriptions, balances, tokens, or credentials.

## Service inventory for the pilot

| Service                            | Role                             | Current free status                                              | Ask-first before enabling            |
| ---------------------------------- | -------------------------------- | ---------------------------------------------------------------- | ------------------------------------ |
| Cloudflare Workers / static assets | app hosting                      | Free quotas verified                                             | account creation                     |
| Cloudflare D1                      | primary cloud database candidate | Free quotas verified                                             | account creation                     |
| Cloudflare R2                      | temporary files                  | Free quotas verified                                             | account creation                     |
| Cloudflare Turnstile               | bot protection                   | Free plan verified                                               | widget creation                      |
| Cloudflare Cron                    | scheduled jobs                   | 5 triggers verified                                              | none beyond Workers                  |
| Neon                               | database alternative             | Free quotas verified                                             | account creation                     |
| Supabase                           | database alternative             | Free quotas verified; pause risk                                 | account creation                     |
| Netlify                            | hosting alternative              | Free credits verified                                            | account creation                     |
| Vercel Hobby                       | hosting                          | commercial use not permitted                                     | do not use for pilot                 |
| Better Auth                        | auth library                     | open-source docs verified                                        | none                                 |
| Resend                             | email                            | free quotas verified; custom domain required to mail other users | domain purchase and account creation |

## Required evaluation fields

The product brief requires cost, commercial use, usage limits, data ownership, privacy, reliability, scalability, and exit strategy for every proposed service. Fields not retrieved from an official source in this pass are marked uncertain. This table does not replace the sections above.

| Service                            | Cost                                                  | Commercial use                                              | Limits / exhaustion                            | Data ownership                         | Privacy                                                                 | Reliability                     | Scalability                   | Exit strategy                           |
| ---------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------- | ------------------------------- | ----------------------------- | --------------------------------------- |
| Cloudflare Workers / static assets | $0 within Free quotas; verified                       | no personal-only Hobby-style clause found; terms can change | 100k requests/day; 10 ms CPU; Error 1027       | uncertain; processor terms not re-read | Cloudflare processes request and stored data; exact DPA terms uncertain | no free-tier SLA found          | quota-bound, not unlimited    | code portable; bindings need adapters   |
| Cloudflare D1                      | included in Workers Free; verified                    | same Cloudflare Free terms as above                         | 500 MB/db; daily read/write caps; queries stop | uncertain                              | stores financial records if chosen; processor terms uncertain           | 7-day Time Travel; not a backup | 500 MB and single-threaded DB | SQL export plus adapter                 |
| Cloudflare R2                      | Free allowances verified                              | same Cloudflare Free terms as above                         | storage and operation caps                     | uncertain                              | temporary files may contain statements; processor terms uncertain       | no free-tier SLA found          | 10 GB-month free              | object export; filesystem adapter       |
| Cloudflare Turnstile               | Free plan $0; verified                                | same Cloudflare terms; widget terms not re-read             | 20 widgets; 10 hostnames                       | n/a for ledger data                    | processes challenge metadata; uncertain detail                          | no free-tier SLA found          | unlimited challenges on Free  | replaceable bot check                   |
| Cloudflare Cron                    | included; 5 triggers verified                         | same Workers Free terms                                     | 10 ms CPU; light jobs only                     | n/a                                    | job logs must exclude financial content                                 | no free-tier SLA found          | not for heavy compute         | Docker/cron or browser jobs             |
| Neon Free                          | $0; quotas verified                                   | uncertain                                                   | compute suspends; 1 GB/project                 | uncertain                              | would store financial records; processor terms uncertain                | 6-hour restore history          | scale-to-zero; not unlimited  | PostgreSQL dump                         |
| Supabase Free                      | $0; quotas verified                                   | uncertain                                                   | 500 MB; pause after 1 week idle                | uncertain                              | would store financial records; processor terms uncertain                | no Free backups                 | pause risk                    | PostgreSQL dump                         |
| Vercel Hobby                       | free within caps; verified                            | personal or non-commercial only                             | monthly caps; Hobby may be disabled            | uncertain                              | hosting would process app traffic                                       | no free SLA reviewed            | not for commercial pilot      | do not use                              |
| Netlify Free                       | $0; 300 credits verified                              | FAQ: commercial use allowed within credits                  | site pauses at credit exhaustion               | uncertain                              | hosting would process app traffic                                       | no free SLA reviewed            | credit-bound                  | static/hosting alternative only         |
| Better Auth                        | open-source library; verified docs                    | library licence not re-read in this pass; uncertain         | self-hosted; no vendor quota                   | app owns auth data                     | credentials stay in Monvra stores                                       | depends on our hosting          | depends on our hosting        | standard session/auth tables            |
| Resend Free                        | 100/day, 3000/month; verified                         | free-forever claimed; custom domain needed for other users  | HTTP 429; no queue                             | email content leaves Monvra            | reset and invite mail is personal data                                  | no free SLA reviewed            | quota-bound                   | other SMTP later; domain still required |
| GitHub Actions                     | free minutes not re-verified                          | uncertain                                                   | uncertain                                      | source code and CI logs                | must not log financial records                                          | uncertain                       | minute-bound if used          | other CI or local scripts               |
| Cloudflare dashboard monitoring    | included visibility; verified as product feature only | same Cloudflare terms                                       | dashboard limits not quantified                | operational metadata                   | must not include balances or descriptions                               | no free uptime SLA              | not an APM replacement        | external uptime check later             |
| Manual FX / CSE prices             | $0; no vendor                                         | n/a                                                         | user effort                                    | user-owned                             | no third-party market feed                                              | user-supplied                   | n/a                           | provider interface later                |
| Rule-based AI                      | $0; no vendor                                         | n/a                                                         | local compute limits                           | local                                  | no external model by default                                            | local                           | browser/CPU bound             | optional user key later                 |

## Failure behaviour required of the application

- If D1 or Workers quotas are exhausted, fail closed with a clear warning. Do not invent balances.
- If email quota or domain is unavailable, do not pretend a reset mail was sent.
- If FX or market-data providers are unavailable, keep the last stored snapshot or require manual entry.
- Independent backups must exist because free-tier recovery windows are short and no free SLA was found.
