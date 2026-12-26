# Spec: intelligence — V1

Status: approved  
Approved: 2026-12-25  
Module: `intelligence`  
Depends on: `ledger`, `budgeting`, `planning`  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Data model: `docs/architecture/DATA-MODEL.md`

## Assumptions

1. This module owns merchant records, merchant aliases, user rules, categorisation suggestions, user corrections, a transparent health score, deterministic insights, and a rule-based assistant over local financial queries. Ledger posting, categories, budgets, tags, planning commitments, charts, households, and API keys stay in their own modules. Creating a merchant, alias, or rule writes no journal. Accepting a merchant suggestion updates user-facing payee metadata only. Accepting a category suggestion on a posted transaction writes a reclassification journal through the existing ledger path so the cash or bank balance stays unchanged and the income or expense posting moves to the new category account.
2. Intelligence records belong to the signed-in user. Households do not exist yet. Queries filter by that user id. UI hiding is not access control. Tables keep a user owner now and must be able to accept a later workspace id without rewriting posted history.
3. A new workspace starts with no merchants, aliases, rules, health-score snapshots, or assistant history. The module does not insert sample merchants, sample rules, or sample insights. Empty books stay empty until the user enters real records.
4. Money stays integer minor units. Ratios, confidence, and health-score factors use integer basis points. Posted amounts keep their original currency. A converted reporting amount uses the FX snapshot stored on the journal. A missing snapshot fails closed for that amount: it is listed as unconverted and is not invented at 1:1 or today's rate.
5. A merchant stores a display name. An alias stores a normalised match string taken from a raw payee or raw description. The original raw description stays on the transaction. Normalising a merchant does not rewrite original amounts, currencies, dates, or journals. Watchlists that currently match a raw payee also match the linked merchant display name after this module ships.
6. A rule stores a priority, one or more conditions, and one or more actions. V1 conditions are: payee or raw description contains or equals a string, financial account id, amount range in integer minor units, and currently uncategorised. V1 actions are: set merchant, set category, and add an existing tag. Rules never change amounts, dates, accounts, or transfer kind. Transfers and credit-card payments are not given income or expense categories.
7. Suggestions stay unapplied until the user accepts them. Creating a rule, importing a statement, or posting a transaction does not silently recategorise books. Low-confidence matches stay suggestions. A reversed transaction is skipped. Import preview may show proposed merchant and category values; those values post only if the user keeps them and commits the batch.
8. Accepting a category on a posted, non-reversed income, expense, or refund writes a balanced reclassification journal: the current income or expense ledger account is reversed for that amount, and the new category account receives it. The original posted journal stays immutable. Derived cash, bank, and card balances stay unchanged. Split transactions are recategorised one split line at a time. Budget spent then follows the new category.
9. The health score is a labelled, explained figure from these factors: savings rate, emergency-fund coverage, debt-to-income, budget adherence, and cash-flow stability. Each factor lists its integer inputs and basis-point result. A factor whose required inputs are missing is unavailable and is omitted from the score rather than invented. The score does not compare the user with a population, peer group, or national average. Snapshots store factor values and the explanation. The score writes no journal.
10. Insights are deterministic local observations, such as uncategorised posted spend, a negative envelope remaining, a watchlist breach, or a bill due within 7 days. Insights cite the records they used. Charts, heatmaps, and downloadable reports stay in `reporting`. Insights write no journal.
11. The V1 assistant answers a bounded set of local queries from posted books, budgets, and planning figures, for example current safe-to-spend, spend in a named category for the current period, and unpaid bills due. Answers are labelled as calculated figures, never as generative AI. The assistant does not post, reverse, recategorise, or allocate without an explicit later user action on the existing surfaces. Generative answers stay unavailable in V1: no free suitable model was verified, and this module does not send financial records to an external model. A later provider interface may accept a user-supplied key only after explicit consent.
12. The signed-in shell can open Intelligence. Reports stay unavailable. Household and later modules stay unopened.
13. The product owner dogfoods on local Docker/PostgreSQL. Tests use synthetic books only. This module does not deploy Cloudflare, buy a domain, create a paid AI service, or scrape merchant directories. Work stays on `develop`. `master` stays protected.
14. Pilot recurring cost stays USD 0 / LKR 0. Intelligence endpoints require an enrolled TOTP session. Account export includes this user's merchants, aliases, rules, health-score snapshots, and accepted corrections. Password-confirmed deletion removes them. Routine logs do not contain payees, raw descriptions, merchant names, rule text, notes, balances, or assistant questions.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give the product owner a trustworthy way to name merchants, review categorisation suggestions, and read explained local insights before charts or a generative assistant exist: keep original statement text, apply a category only through a reclassification that leaves cash balances unchanged, score financial health from listed factors, and answer a few local questions from the same figures the rest of the app already shows.

The user of this module is the product owner, running Monvra locally first. Success means they can create a merchant and a rule, import or post an uncategorised LKR expense, accept a merchant and category suggestion, see the cash balance unchanged and the category updated, read a health score whose factors are visible, ask the assistant for safe-to-spend, export and delete those intelligence records with the account, and still see an honest unavailable state for reports. No sample merchants or rules appear. B6 and E3 can be marked present only after these criteria pass. E2 can be marked present only for the rule-based assistant and remains CONDITIONAL because generative answers stay unavailable.

## Tech Stack

Accepted from research, ledger, ADR-003, ADR-004, and ADR-006. No new hosted AI service.

- Domain: host-independent merchant matching, rule evaluation, reclassification eligibility, health-score factors, insight derivation, and assistant query rules in `packages/domain`
- API: existing Hono app, Zod at Monvra-owned HTTP boundaries, enrolled-session gate already used by ledger, budgeting, and planning routes
- Persistence: PostgreSQL for Docker/local; D1 SQL for a future authorised cloud path
- UI: existing React, Vite, Tailwind, and design-system primitives
- Quality: existing ESLint, Prettier, Vitest, React Testing Library, Playwright

No floating-point money library, no generative model SDK, no merchant-directory API. Application dependencies must remain compatible with `AGPL-3.0-or-later`. Matching, scoring, insights, and assistant answers stay deterministic in-process calculations.

## Commands

Existing identity, FX, ledger, import-export, budgeting, planning, investments, and business commands remain. This module adds no separate package manager.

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

Cloud deploy commands stay documented and unrun without authorisation.

## Project Structure

```
packages/domain/src/                 → merchant matching, rules, reclassification eligibility, health score, insights, assistant queries
packages/infra-db/migrations/        → intelligence SQL for Postgres and D1
apps/api/src/                        → intelligence routes behind the enrolled-session gate
apps/web/src/                        → merchant, rule, suggestion, health-score, insight, and assistant surfaces
docs/FEATURE-CHECKLIST.md
docs/security/SECURITY-MODEL.md
docs/security/PRIVACY-AND-COMPLIANCE.md
README.md
CHANGELOG.md
```

`packages/domain` still must not import Cloudflare, D1, R2, Hono, React, or Better Auth.

Suggested records, named at implementation if the meaning stays the same:

- `merchant`: owner user id, display name, archived flag
- `merchant_alias`: owner user id, merchant id, normalised match string
- `categorisation_rule`: owner user id, priority, enabled flag
- `categorisation_rule_condition`: owner user id, rule id, condition kind, match text, optional account id, optional min and max minor units
- `categorisation_rule_action`: owner user id, rule id, action kind, optional merchant id, optional category id, optional tag id
- `transaction_merchant`: owner user id, transaction id, merchant id
- `health_score_snapshot`: owner user id, scored-on date, score basis points, explanation JSON of factor inputs and results
- merchant suggestions, category suggestions, insights, and assistant answers are derived, not stored as posted cash balances

A merchant is not a payee string copied over the original raw description. A health-score snapshot is not a posted balance.

## Code Style

Keep the existing style: strict TypeScript, named exports, Zod at boundaries, calm UI copy, no fake figures.

```ts
export type RuleMatchInput = {
  payee: string;
  rawDescription: string;
  amountMinor: number;
  accountId: string;
  categoryId: string | null;
  reversed: boolean;
};

export function ruleMatches(
  rule: { enabled: boolean; conditions: Array<{ kind: string; value: string }> },
  input: RuleMatchInput,
): boolean {
  // reversed rows never match
  // amount conditions use integer minor units
}

export function healthScore(factors: Array<{
  id: string;
  available: boolean;
  resultBasisPoints: number | null;
}>): { status: 'available' | 'unavailable'; scoreBasisPoints: number | null } {
  // omit unavailable factors
  // return unavailable when no factor can be computed
}
```

Rules:

- Parse money input from a decimal string into integer minor units using the currency exponent. Parse rates and scores as integer basis points. Do not persist `Number` floats.
- Creating a merchant, alias, or rule writes no journal.
- Accepting a merchant suggestion writes no journal and does not change a derived balance.
- Accepting a category suggestion on a posted row writes a reclassification journal and leaves cash, bank, and card balances unchanged.
- Fail closed when a foreign-currency posted amount has no stored FX snapshot for a converted insight or score input.
- Never log payees, raw descriptions, merchant names, rule text, notes, balances, or assistant questions.
- Reports stay unavailable after intelligence ships.

## Testing Strategy

- Unit: merchant alias matching is case-insensitive and trim-normalised; a reversed row is not suggested; a rule amount range uses integer minor units; transfers are not given income or expense categories; reclassification eligibility refuses a reversed or transfer row; health score omits unavailable factors and returns unavailable when no factor can be computed; assistant answers cite calculated figures; domain intelligence boundary
- API/integration: unauthenticated intelligence requests return 401; signed-in without TOTP returns 403; create merchant, alias, and rule; another user cannot read these rows; creating a rule does not change balances; accepting a merchant leaves balances unchanged; accepting a category writes a reclassification and leaves the cash balance unchanged; export includes intelligence records; deletion removes them
- Component: empty intelligence state, merchant and rule create, unapplied suggestion, accepted category with unchanged cash balance, health score with listed factors, assistant safe-to-spend answer, reports still unavailable
- E2E: enrolled user posts an uncategorised LKR expense, creates a matching rule, accepts the category suggestion, and sees the cash balance unchanged and the expense category updated; keyboard can accept a suggestion; reports remain unavailable
- Accessibility: axe or equivalent on intelligence screens; WCAG 2.2 AA remains the target
- Docker: Compose path can persist a merchant, a rule, and an accepted category correction against PostgreSQL
- Fixtures: synthetic books only. No sample merchants or rules in a real workspace

Do not claim a check passed unless it was run.

## Boundaries

- Always: keep money in integer minor units and scores in integer basis points; keep original raw descriptions; keep suggestions unapplied until the user accepts them; reclassify posted categories through an immutable-journal path that leaves cash balances unchanged; require an enrolled TOTP session; filter intelligence rows by owner; write explicit Postgres and D1 migrations; keep unfinished modules unavailable; use synthetic fixtures; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: auto-applying rules without a user accept; storing sample merchants; deploying; adding a dependency whose licence is unclear; introducing a workspace table before `household`; sending financial records to any external model; storing a user-supplied AI provider key; fetching a merchant directory
- Never: silently recategorise posted books; rewrite original raw descriptions or posted amounts; invent an FX rate, health-score factor, or peer comparison; present a calculated answer as generative AI; let the assistant post ledger changes; treat UI hiding as access control; implement charts, reports, households, or API keys in this module; show fake financial data; mix sample merchants into a real workspace

## Success Criteria

1. `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
2. An enrolled user can create a merchant and an alias. Linking a posted transaction to that merchant keeps the original raw description and does not change any derived account balance.
3. An enrolled user can create a prioritised rule with V1 conditions and actions. Creating the rule writes no journal and does not recategorise existing transactions.
4. Matching posted rows produce suggestions. Suggestions stay unapplied until the user accepts them. Reversed rows, transfers, and credit-card payments do not receive income or expense category suggestions.
5. Accepting a category suggestion on a posted, non-reversed income, expense, or refund writes a reclassification journal. The original journal stays immutable. The cash, bank, or card balance stays unchanged. Budget spent follows the new category.
6. Import preview may show a proposed merchant or category. Committing the batch posts only the values the user kept. Uncommitted preview changes no balances.
7. The health score lists savings rate, emergency-fund coverage, debt-to-income, budget adherence, and cash-flow stability, with integer inputs. A missing input leaves that factor unavailable. The score is unavailable when no factor can be computed. No population comparison appears.
8. Insights name uncategorised posted spend, budget or watchlist breaches, and bills due within 7 days, and they cite the records used. Insights do not invent figures.
9. The assistant answers the bounded local queries from the same posted, budget, and planning figures the rest of the app uses. Answers are labelled as calculated. The assistant does not post, reverse, recategorise, or allocate. Generative answers stay unavailable.
10. Unauthenticated intelligence requests fail closed. A password-only or otherwise unverified session cannot read or write intelligence records. One user cannot read another user's merchants, rules, scores, or suggestions.
11. Account export includes merchants, aliases, rules, health-score snapshots, and accepted corrections. Password-confirmed deletion removes those records.
12. The signed-in shell can open the intelligence surface. Reports remain unavailable. Empty books show an honest empty intelligence state. No fake balances, sample merchants, or sample rules appear.
13. Intelligence migrations apply on PostgreSQL. D1 migration SQL exists even though cloud deploy stays unrun.
14. Security model, privacy draft, feature checklist, README, and CHANGELOG describe merchants, rules, reclassification, the health score, the rule-based assistant, and remaining unavailable reports. B6 and E3 can be marked present only after these criteria pass. E2 stays CONDITIONAL while generative answers remain unavailable.
15. No mandatory paid service is added. New packages are AGPL-compatible. Audit events record merchant, rule, correction, and score-snapshot changes without writing payees, raw descriptions, merchant names, rule text, notes, balances, or assistant questions into routine logs.

## Out of Scope (Deferred)

- Auto-applying rules on import commit or transaction post without a user accept
- Generative assistant answers, user-supplied model keys, and any external model processing — E2 remains CONDITIONAL
- Merchant-directory lookup or web scraping
- Detecting recurring bills or subscriptions from posted history
- Long-term planning, retirement scenarios, and Monte Carlo simulations — C3 remains unstarted from `planning`
- Charts, heatmaps, and downloadable reports — `reporting`
- Household shared rules or merchants — `household`
- Versioned public REST API keys — `developer-platform`
- Production Cloudflare deploy
- Conflict-free offline intelligence edits across devices or household members

## Open Questions

None blocking if the bounded V1 assumptions above are accepted: suggestions stay unapplied until accepted, merchant links keep the original raw description, posted category changes use a reclassification journal that leaves cash balances unchanged, the health score uses the five listed factors and fails closed when inputs are missing, the assistant stays rule-based, generative answers stay unavailable, and reports stay unavailable.
