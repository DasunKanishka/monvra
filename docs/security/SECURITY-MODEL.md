# Security model

Status: identity, FX, ledger, import-export, budgeting, planning, investments, business, intelligence, reporting, household, developer-platform, spreadsheet-import, third-party-migration, recurrence-detect, loan-payoff, long-term-planning, and report-downloads draft. This is not a completed production security review.

## Assets

Current assets include account credentials, session cookies, TOTP secrets, backup codes, passkey records, preference fields, the owner’s manual FX rates and conversion snapshots, the owner’s ledger books, import batches, temporary raw statement files, the owner’s budget periods, envelopes, allocations, tags, and watchlists, the owner’s recurring bills, occurrences, savings goals, contributions, loans, loan payments, recurrence dismissals, card payoff terms, and long-term scenarios, the owner’s portfolios, securities, prices, lots, and benchmark series, the owner’s businesses, clients, invoices, mileage records, and tax-rate tables, the owner’s merchants, aliases, categorisation rules, merchant links, category corrections, and health-score snapshots, plus household workspaces, memberships, hashed invitation tokens, transaction comments, hashed API keys, and webhook signing secrets. The current build derives balances from posted postings, keeps budget allocations and planning commitments separate from those balances, keeps holding market value distinct from posted cash, keeps unpaid invoices out of posted cash, derives reports from posted and already-computed figures, derives recurrence candidates from posted history, derives payoff plans from outstanding loans, card liabilities, and stored card terms, derives long-term percentile paths from an authorised snapshot in the browser, and does not invent market rates, sample books, sample budgets, sample schedules, sample portfolios, sample clients, sample merchants, sample rules, sample report rows, sample suggestions, sample card terms, or sample scenarios.

## Trust boundaries

- Browser to web app
- Web app to same-origin `/api` and `GET /health`
- Node API to PostgreSQL
- Cloudflare Worker to PostgreSQL, after a future authorised deploy
- Operator backup commands to local backup storage or an optional private S3-compatible bucket
- Local env files and process environment
- Optional Cloudflare Turnstile, only when keys are configured

## Current controls

- Fail closed on invalid API env, including a missing or short Better Auth secret.
- Better Auth handles registration, password sign-in, sessions, TOTP, backup codes, and passkeys. Telemetry is off.
- Workspace, preference, session, export, deletion, currency catalogue, FX, ledger, import, restore, budget, planning, recurrence detection, loan payoff, long-term planning, investment, business, intelligence, reporting, household, and developer-platform management routes require an enrolled session whose second factor has been verified. Unauthenticated reporting, household, key-management, webhook-management, recurrence-detection, payoff, scenario, and `/api/v1` financial requests return 401.
- Public V1 ledger routes require `Authorization: Bearer` with a hashed API key. A session cookie is not accepted as a public financial credential. A `ledger:read` key cannot post or reverse. A key cannot exceed the owning user's workspace rights. A viewer membership cannot write through a key. A revoked key returns 401.
- Password sign-in for an enrolled user starts a TOTP challenge. A passkey sign-in still requires TOTP before workspace access.
- Auth cookies are HTTP-only. `Secure` follows `MONVRA_ENV === 'production'`.
- Better Auth database rate limiting covers registration, login, and TOTP. Account lockout after repeated failed second-factor attempts stays enabled.
- Turnstile is enforced when both keys exist. Absent keys leave a documented bot-protection gap. Rate limiting is not skipped in that case.
- Account export returns identity, preference, session, passkey metadata, that user’s FX rates and snapshots, that user’s personal ledger records, that user’s import batches, that user’s budget records, that user’s planning records, that user’s recurrence dismissals, that user’s card payoff terms, that user’s long-term scenarios, that user’s investment records, that user’s business records, that user’s intelligence records, household memberships, and household records that user is allowed to read, without secrets, invite token hashes, key hashes, or webhook signing secrets. Deletion requires password confirmation and removes personal FX, ledger, import, budget, planning, recurrence dismissal, card payoff term, long-term scenario, investment, business, intelligence, API key, and webhook rows through owner cascade. Deletion is refused while the user owns a household that still has other members.
- FX rates stay personal to the enrolled user. Ledger, import, budget, planning, recurrence, investment, business, intelligence, and reporting queries filter by the selected workspace and membership. A missing `X-Monvra-Workspace` header uses the personal workspace. One user cannot read another user’s rates, snapshots, personal books, batches, envelopes, tags, watchlists, bills, goals, loans, recurrence candidates, card payoff terms, payoff plans, long-term scenarios, portfolios, securities, prices, lots, businesses, clients, invoices, mileage, merchants, rules, scores, suggestions, or report figures. A non-member cannot read household books. A viewer write returns 403. Missing rates fail closed. A missing journal FX snapshot lists that report amount as unconverted and does not invent a rate. Allocating or transferring envelope amounts does not post a journal or change derived account balances. Creating, skipping, linking, or projecting a planning commitment does not post a journal by itself. Recurrence detection reads posted history and stored dismissals, writes no journal, and creates no bill. Accepting a candidate creates a bill through the existing planning path and leaves past posts unlinked. Dismissing a candidate stores the dismissal. A viewer can read candidates and cannot accept or dismiss. A payoff run writes no journal, changes no remaining principal, and rewrites no unpaid schedule row. Mixed-currency debts and missing card terms fail closed. A viewer can read a payoff plan and stored card terms and cannot save terms. A scenario save or snapshot writes no journal and does not change cash-flow or safe-to-spend. Missing FX fails closed. A viewer can read scenarios and snapshots and cannot save. Recording an investment price does not post a journal. A buy, sell, cash dividend, or cash fee posts a balanced journal. Creating or sending an invoice does not post a journal. Linking a matching posted income row marks an invoice paid without writing a second journal. Creating a merchant or rule writes no journal. Accepting a merchant leaves balances unchanged. Accepting a posted category writes a reclassification journal and leaves cash, bank, and card balances unchanged. A report read or CSV, JSON, PDF, or XLSX download writes no journal and changes no derived balance. Creating a household, inviting, accepting, commenting, or switching workspace writes no journal. Creating a key, revoking a key, registering a webhook, or reading API docs writes no journal.
- Invitation accept tokens are hashed with SHA-256. The plaintext token is returned once. Invitations expire after 7 days. A mismatched invitee email, expired invitation, revoked invitation, or already accepted invitation is refused. Invite mail is not sent.
- API keys are hashed with SHA-256. The plaintext key is returned once. Later lists show the prefix and never the hash. Webhook signing secrets are stored so later deliveries can be HMAC-signed and are never returned again. Webhook URLs are untrusted: private, link-local, and metadata addresses are refused after host resolution, and redirects onto a refused address are not followed.
- Posted journals stay immutable. Corrections write reversing journals. Category corrections write a reclassification journal and leave the original journal posted. Reconciliation does not invent a balancing transaction. Import reverse writes reversing journals and leaves posted history in place.
- Preview stores a batch and may keep the raw statement until commit or discard. Preview does not change derived balances. After commit or discard, the raw statement file is deleted.
- Spreadsheet preview accepts base64 XLSX bytes up to 512 KiB decoded. Inspect lists worksheets and headers and writes no batch. XLS, encrypted, macro-bearing, unreadable, and oversized workbooks fail closed. Spreadsheet import reuses enrolled-session, workspace, and write-role gates.
- Migration preview accepts an Actual zip up to 8 MiB decoded or Firefly CSV parts within the 512,000-character statement cap. Preview writes no journal and creates no account. Commit is allowed only in an empty selected workspace. Encrypted, incomplete, unreadable, and oversized Actual zips fail closed. Raw migration bytes are deleted after commit or discard. Migration reuses enrolled-session, workspace, and write-role gates.
- Duplicate import fingerprints are unique per financial account. Re-import skips those lines and does not change balances.
- Restore of a Monvra JSON books export is allowed only when the owner has no financial accounts. Restore remaps rows onto the signed-in owner and does not invent sample books.
- Actual and Firefly migration is allowed only when the selected workspace has no financial accounts. Unsupported rules, bills, goals, loans, and other fields are reported and not imported.
- Import does not request or store bank credentials.
- Ledger audit events record account create, posting, reversal, and reconciliation finish without storing payees, notes, or balances. Import audit events record batch commit and reverse without writing statement bodies, payees, or balances. Budget audit events record envelope allocation, transfer, and period close without writing amounts, payees, or tag names into routine logs. Planning audit events record bill, goal, loan, link, skip, recurrence accept, recurrence dismiss, card payoff term saves, and scenario saves without writing payees, notes, balances, merchant names, commitment names, card names, scenario names, pots, rates, or simulation payloads into routine logs. Investment audit events record portfolio, security, price, and trade changes without writing security names, tickers, quantities, prices, balances, or notes into routine logs. Business audit events record profile, client, invoice, mileage, and tax-table changes without writing business names, client names, invoice notes, mileage purposes, balances, or notes into routine logs. Intelligence audit events record merchant, rule, correction, and snapshot changes without writing payees, raw descriptions, merchant names, rule text, assistant questions, balances, or notes into routine logs.
- FX rates are manual or user-override only. This build does not scrape CBSL or call a paid FX API.
- Parameterised SQL is used for Monvra-owned preference, export, session, FX, ledger, import, budget, planning, recurrence, payoff, long-term planning, investment, business, intelligence, reporting, household, developer-platform, and operator queries.
- React output encoding for shell copy.
- Security headers on the API and on the Vite preview server, including `script-src 'self'`. Turnstile script and frame origins are added only when a site key is configured.
- The local Vite development server allows the React Refresh inline preamble and the HMR websocket. That exception is not used by preview or production.
- The service worker uses network-only handling for `/api/*` and `/health`.
- Secret redaction in structured API logs.
- Gitignore for env files with values and for `resources/`.
- Passwords stay on Better Auth `scrypt`. Workers Free allows 10 ms CPU per request. This module does not weaken hashing to fit that cap. Docker and local Node remain the dogfood runtime if a Worker cannot verify `scrypt` honestly.
- PDF and XLSX reports are generated locally in memory and are not stored. Only enrolled members of the selected workspace, including viewers, can download them. Account, category, and tag names resolve only within that workspace. Responses use `Cache-Control: no-store`, and the browser releases temporary object URLs. Downloads add no audit record. Spreadsheet names are plain text cells. PDF and XLSX requests are limited to 3,660 inclusive days.

## Production controls

- Production requires a valid database URL, authentication secret, HTTPS public origin, and owner email. Remote PostgreSQL connections verify TLS. Trusted origins and passkeys use the configured public origin.
- Production registration allows only the configured owner and one user. Household invitations and adding other members are refused until legal review.
- A route-inventory test classifies every API route as public or protected. Financial routes enforce enrolled sessions, workspace membership, and write roles.
- Production web and API responses include CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and Permissions-Policy. API responses containing account or financial data use `Cache-Control: no-store`.
- Cookie-authenticated state changes from foreign origins are rejected. Bearer-authenticated `/api/v1` requests remain supported.
- Request bodies are limited to 2 MiB, or 12 MiB for migrations. Imports, migrations, reports, and account exports share a database-backed limit of 30 requests per user per minute. The Reports screen loads its views through one `/api/reports/dashboard` request.
- Webhooks have a five-second timeout and refuse private, loopback, link-local, and metadata destinations in production.
- Production stores pending files in PostgreSQL. Files are removed on commit, discard, and account deletion; abandoned files expire after seven days.
- Local transaction drafts are stored separately for each user and workspace. Older unassigned drafts are restored only after an explicit user action.
- Full-database backups use AES-256-GCM with a separate backup key. Restore targets a separate empty database and removes sessions and pending authentication challenges.
- Separate migration and application database roles are documented in [Docker deployment](../deployment/DOCKER-DEPLOYMENT.md#separate-database-roles).
- Structured request logs record a generated request ID, route pattern, status, and duration.

## Deferred controls

File-upload scanning, automatic FX ingestion, PDF import, later-module public routes, OAuth apps, a paid API gateway, and reliable Workers webhook delivery remain deferred. Hosted security checks require an authorised deployment. PDF statement import remains unavailable. Do not treat this build as a production launch. See [incident response](../deployment/INCIDENT-RESPONSE.md).

Email verification, password-reset mail, and invite mail stay unavailable until a sending domain is authorised. The UI does not claim delivery.

## Logging

API logs are JSON. Keys matching authorization, cookie, password, secret, token, credential, payee, notes, balance, amount, posting, contents, statement, rawDescription, categoryName, reportTotal, incomeMinor, expenseMinor, netMinor, spentMinor, commentBody, householdName, workspaceName, inviteeEmail, inviteToken, apiKey, keyHash, signingSecret, webhookSecret, scenarioName, startPotMinor, returnBps, volatilityBps, or inflationBps are replaced with `[redacted]`. Transaction descriptions, balances, category names, report totals, statement bodies, comment bodies, household names, invitee emails, invite tokens, API keys, webhook secrets, scenario names, pots, rates, and full conversion, posting, or simulation payloads stay out of routine logs.
 PDF and XLSX download logs contain only the format, outcome, and duration; report contents and names are excluded.

## Dependencies

Application packages are pinned and must remain compatible with `AGPL-3.0-or-later`. Runtime licences checked at implementation include React MIT, Tailwind MIT, Vite MIT, `vite-plugin-pwa` MIT, Better Auth MIT, `@better-auth/passkey` MIT, `qrcode` MIT, Inter, Playfair Display, and Source Code Pro OFL-1.1. Playwright is Apache-2.0. PDFKit and ExcelJS are MIT. Noto Sans Sinhala and Noto Sans Tamil are OFL-1.1. The interface icons in `apps/web/src/components/ui/icon.tsx` are drawn for Monvra under the project licence; no icon package or font is loaded. See `docs/research/REPORT-DOWNLOAD-LIBRARIES.md` for transitive licences and audit findings. axe-core is MPL-2.0 and is a development dependency.

The web build writes `third-party-notices.txt` with the licence and notice files of every production dependency, and the app links it beside the source offer. A dependency that declares no licence stops the build.

## Reporting

See `SECURITY.md`.
