# Spec: research — V1

Status: completed  
Approved: 2026-12-22  
Completed: 2026-12-22  
Module: `research`  
Depends on: —  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`

## Assumptions

1. This module produces research and architecture documents only. It writes no application code.
2. The initial market is Sri Lanka. Default currency research starts from LKR; default timezone research starts from Asia/Colombo; default locale is International English.
3. V1 includes the full initial-release list from the product brief, except automated bank aggregation and general asset & liability tracking.
4. Pilot operation must stay within a target recurring infrastructure cost of USD 0 / LKR 0, using permanent free allowances rather than trials.
5. Preferred infrastructure candidates are researched and compared; this spec does not pre-select the winner.
6. Legal and privacy findings identify requirements and blockers. They are not a substitute for licensed legal review.
7. 31/12/2026 is a progress checkpoint, not a requirement to finish this module or the product by that date.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Establish what is technically, commercially, legally, and operationally feasible before Monvra implementation starts.

The user of this module is the product owner and later implementers. Success means every later module can be specified and built from sourced conclusions, named limitations, and an architecture that protects ledger integrity, privacy, and the zero-cost pilot constraint.

Research must cover every feature in the product brief, including the two capabilities excluded from initial implementation.

## Tech Stack

No application stack is chosen in this module. The preferred starting points in the product brief are candidates to verify:

- Frontend: React, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, PWA, Recharts or an equivalently licensed charting library
- Backend: Next.js, TypeScript, Hono or another Cloudflare-compatible framework, REST, Zod
- Database: Cloudflare D1 preferred candidate; Drizzle ORM evaluated; local Docker database required
- Files: Cloudflare R2 preferred candidate; local filesystem adapter required
- Auth: Better Auth and other open-source options evaluated, including D1 compatibility, passkeys, TOTP, and recovery
- Hosting alternatives: Cloudflare, Neon, Supabase, Vercel, Netlify, and other genuinely free commercially usable options
- Testing later: Vitest, Playwright, React Testing Library

A candidate is accepted only after current official pricing, terms, licence, limits, and runtime compatibility are recorded.

## Commands

This module has no application build. Verification is document inspection:

```
List required docs: ls docs/research docs/architecture
Check feature statuses: rg -n "VERIFIED|FEASIBLE|CONDITIONAL|BLOCKED|FUTURE" docs/research/FEATURE-FEASIBILITY.md
Check source dating: rg -n "Retrieved|Accessed|Source|verified|uncertain" docs/research docs/architecture
Confirm no app scaffold yet: test ! -f package.json
```

## Project Structure

```
docs/intent/monvra.md                              → Confirmed intent
spec/capability-map.md                             → Approved module map
spec/SPEC-research.md                              → This spec
docs/research/FEATURE-FEASIBILITY.md               → Every requested feature, classified
docs/research/SRI-LANKA-FINANCIAL-ECOSYSTEM.md     → Banks, formats, FX, providers, regulation
docs/research/FREE-INFRASTRUCTURE.md               → Hosting, data, auth, email, APIs, AI, backups
docs/architecture/ARCHITECTURE.md                  → Chosen architecture and deployment model
docs/architecture/ARCHITECTURE-DECISIONS.md        → Major decisions and rejected alternatives
docs/architecture/DATA-MODEL.md                    → Financial and application data model
```

Later modules own application source, tests, and the remaining repository documents listed in the product brief.

## Code Style

Documents use Markdown. Each important technical conclusion records source, date, currency of the source, pricing and licensing, limitations, alternatives, and whether the conclusion is verified or uncertain.

Example of the required conclusion shape:

```markdown
### Cloudflare D1 free tier

- Source: official Cloudflare D1 pricing and limits pages
- Retrieved: 2026-12-22
- Status: verified | uncertain
- Cost: permanently free within stated quotas; quotas quoted from the source
- Commercial use: permitted | restricted | unclear
- Limits: what happens when the quota is exceeded
- Data ownership: ...
- Privacy: what data Cloudflare processes
- Reliability: SLA present or absent
- Scalability: behaviour as client count grows
- Exit strategy: export path and rebuild risk
- Alternatives: Neon, Supabase, local PostgreSQL
```

Do not invent features, APIs, integrations, prices, bank formats, or legal duties. Do not treat a marketing page as proof of compatibility.

## Testing Strategy

This module is verified by review against the success criteria, not by unit tests.

Review checks:

- Every product-brief feature has one status: VERIFIED, FEASIBLE, CONDITIONAL, BLOCKED, or FUTURE
- Automated bank aggregation and asset & liability tracking are researched and marked FUTURE or BLOCKED for V1, with a future integration boundary noted
- Every proposed external service has the required cost, commercial-use, limits, ownership, privacy, reliability, scalability, and exit-strategy notes
- Sri Lankan bank statement research covers the named institutions and does not assume identical CSV columns
- FX research covers LKR, licensing, redistribution, and the difference between indicative rates and bank transaction rates
- PDPA No. 9 of 2022, the 2025 Amendment Act, commencement gazettes, and 1 January 2027 provisions are cited from official or clearly identified sources
- Architecture, decisions, and data model follow from the research and keep financial logic independent of a single host
- Data model uses integer minor units, preserves original currency amounts, and separates balances, budget allocations, actuals, and projections
- Uncertain items are labelled uncertain

## Boundaries

- Always: cite sources; date retrieval; classify every feature; distinguish zero-cost quota operation, production-grade reliability, and unlimited scalability; document free-tier failure behaviour; keep `resources/` out of git
- Ask first: creating accounts on any external service; enabling billing; buying a domain; contacting banks or data providers; treating a legal finding as launch clearance
- Never: write application code in this module; invent research conclusions; claim a service is permanently free if the provider can change terms; assume bank APIs, free commercial data licences, or identical statement formats; request or store online-banking passwords; recommend scraping private internet-banking sessions; introduce paid infrastructure; mix sample financial data into a real-user plan

## Success Criteria

1. These files exist and are internally consistent:
    - `docs/research/FEATURE-FEASIBILITY.md`
    - `docs/research/SRI-LANKA-FINANCIAL-ECOSYSTEM.md`
    - `docs/research/FREE-INFRASTRUCTURE.md`
    - `docs/architecture/ARCHITECTURE.md`
    - `docs/architecture/ARCHITECTURE-DECISIONS.md`
    - `docs/architecture/DATA-MODEL.md`
2. Every feature in the product brief appears in `FEATURE-FEASIBILITY.md` with exactly one classification and a short implementation note.
3. Initial-release exclusions are explicit: automated bank aggregation; asset & liability tracking.
4. `FREE-INFRASTRUCTURE.md` compares the named hosting and database candidates, plus auth, email, storage, backups, scheduled jobs, monitoring, CI/CD, FX, market data, and AI options that can run at zero recurring cost.
5. The chosen architecture can run on a provider free subdomain, support Docker self-hosting, and keep the financial domain independent of Cloudflare-specific APIs.
6. `DATA-MODEL.md` evaluates the entities named in the product brief and documents multicurrency posting, FX snapshots, and ledger invariants at design level.
7. Legal and operational blockers are listed, including any email, backup, market-data, or AI gaps that force a degraded or manual fallback.
8. No conclusion is presented as verified without a source.
9. No application scaffold, dependency install, or hosted service is created by this module.

## Out of Scope (Deferred)

- Application implementation — belongs to later modules after this spec's documents exist
- `foundation` through `hardening` specs — written in dependency order after this module is approved and completed
- README, CONTRIBUTING, CHANGELOG, SECURITY, LICENSE, deployment, privacy drafts, and API docs — produced with the modules that make them true
- Automated bank aggregation and general asset & liability tracking as V1 product features — researched only
- Paid domains, paid APIs, paid AI, and pay-as-you-go upgrades
- Public launch and custom-domain requirement

## Open Questions

None blocking. Preferred stack and hosting candidates remain research inputs, not decisions, until `FREE-INFRASTRUCTURE.md` and `ARCHITECTURE-DECISIONS.md` record the comparison.
