# Privacy and compliance

Status: draft for legal review. This document is not a privacy policy, not terms of use, and not launch clearance.

Legal review is required before inviting anyone beyond the product owner. Research notes on Sri Lanka PDPA commencement are in `docs/research/FEATURE-FEASIBILITY.md`. PDPA Parts I and III are scheduled to commence on 1 January 2027. Commencement of other parts was not fully verified. This draft is not legal advice.

## Current processing

The local and Docker path stores account name, email, password hash, TOTP enrollment state, backup codes, passkey metadata, session metadata, locale, timezone, and currency preferences, plus the signed-in user’s manual FX rates, conversion snapshots, ledger books, import batches, migration batches, budget periods, envelopes, allocations, tags, watchlists, recurring bills, occurrences, savings goals, contributions, loans, loan payments, recurrence dismissals, card payoff terms, long-term scenarios, portfolios, securities, prices, lots, benchmark series, businesses, clients, invoices, mileage records, tax-rate tables, merchants, aliases, categorisation rules, merchant links, category corrections, health-score snapshots, personal and household workspaces, memberships, invitation records, transaction comments, hashed API keys, webhook endpoints, and webhook event logs. Personal books stay private to that user. A household member can read household records according to role. Recurrence detection reads posted history in the selected workspace and stores a dismissal only after the user dismisses a candidate. Detection is a local calculation and does not send financial records to an external model. Payoff planners read outstanding loans, derived card liabilities, and stored card terms in the selected workspace. A planner run is a local calculation and does not write a journal. Long-term scenarios store named inputs and seed. A snapshot is an authorised local calculation. The browser runs the 1,000 paths and does not send financial records to an external model.

The health endpoint reports API and persistence status only. Sample financial data and automatic market-rate feeds are not collected. A statement file or XLSX workbook is accepted only from an enrolled writer of the selected workspace, kept only until preview commit or discard, then deleted. An Actual zip or Firefly CSV set is accepted only from an enrolled writer of an empty selected workspace, kept only until migration commit or discard, then deleted. Import does not request bank credentials. Migration does not request Actual or Firefly passwords. PDF statement import is not collected.

The web app stores the selected theme in `localStorage` under `monvra-theme`. Unposted transaction drafts stay on the device under `monvra-ledger-drafts` until the user posts them. Those values are not session credentials. Session tokens stay in HTTP-only cookies.

The signed-in user can export identity, preference, FX, ledger, import, budget, planning, recurrence dismissals, card payoff terms, long-term scenarios, investment, business, intelligence, membership, readable household data, and key and webhook metadata without plaintext keys, hashes, or signing secrets, and delete the account after password confirmation. Deletion removes identity records and that user’s personal FX, ledger, import, budget, planning, recurrence dismissal, card payoff term, long-term scenario, investment, business, intelligence, API key, and webhook rows. Deletion is refused while the user owns a household that still has other members. Reports are derived from those source records and add no stored report table. Posted transactions can also be downloaded as CSV or JSON. The current filtered report can be downloaded as CSV, JSON, PDF, or XLSX. PDF and XLSX files are generated locally in memory and are not stored by Monvra. They are available only to enrolled members of the selected workspace, including viewers, and contain applied filters, totals, category names, daily expenses, previous-period comparison, and unconverted amounts. They exclude individual transactions, payees, descriptions, and notes. Responses are not cached, and routine logs exclude report contents. A file saved by the user remains under that user's control. Hardening remains the next module. PDF statement import remains unavailable. A Monvra JSON books export can be restored only into an empty workspace of that owner. Changing primary currency does not rewrite stored conversion snapshots or posted amounts. Budget allocations and planning commitments stay separate from account balances. Holding market value stays distinct from posted cash. Unpaid invoices stay distinct from posted cash. Merchant links keep the original raw description. Category corrections leave cash balances unchanged. Health-score snapshots store listed factor inputs. Assistant questions stay local calculated queries. Generative answers stay unavailable, and financial records are not sent to an external model. Report reads and downloads write no journal. A selected household report uses that household's posted figures. Combined reports that mix members' personal books stay unavailable. Invitee email is stored so the matching enrolled user can accept. The accept token is stored only as a hash.

No advertising or third-party behavioural tracking is present. Optional Turnstile, when keys exist, sends a challenge token to Cloudflare for bot checking. Creating a Turnstile widget remains ask-first.

## Intended later processing

Later modules will process financial records for the product owner and, after legal review, a small known circle. Sample data must not be mixed into a real workspace.

## Cross-border and hosting

Local Docker keeps data on the machine that runs Compose. A future Cloudflare deploy would process data on Cloudflare infrastructure. Processor terms were not fully re-verified in research and need legal review before circle onboarding. Cloud deploy remains ask-first.

## Email and circle access

Outbound mail to other users depends on a verified sending domain. Until that is authorised, recovery and invites that need email stay limited. Monvra does not claim that a reset, verification, or invite email was delivered. Dogfood recovery uses backup codes, authenticated password change, and a local operator path.

## What this draft does not do

- It does not authorise a public launch.
- It does not replace a lawyer-reviewed privacy notice or terms.
- It does not claim PDPA, GDPR, or other compliance.
