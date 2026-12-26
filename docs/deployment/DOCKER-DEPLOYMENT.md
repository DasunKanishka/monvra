# Docker deployment

Local and self-hosted development uses Docker Compose with PostgreSQL. Cloudflare is not required.

```bash
docker compose up --build
curl -sS http://127.0.0.1:8787/health
```

The API reports `persistence: "up"` when PostgreSQL answers `SELECT 1`.

Compose starts PostgreSQL and the API. The web app is started separately:

```bash
pnpm --filter @monvra/web dev
```

Compose injects:

```text
MONVRA_ENV=development
PORT=8787
DATABASE_URL=postgres://monvra:monvra@db:5432/monvra
```

Compose also loads gitignored `.env.local` when that file exists, then overrides `DATABASE_URL` so the API reaches PostgreSQL as `db`. `BETTER_AUTH_SECRET` must be the same value for the Compose API and the local Node API. Better Auth encrypts TOTP secrets and backup codes with that secret. Switching between Compose and local Node with two different secrets makes authenticator and backup-code verification fail.

Turnstile keys are optional. When `TURNSTILE_SECRET_KEY` and `TURNSTILE_SITE_KEY` are absent, registration and login stay rate-limited and the UI records that the bot check is not configured. Creating a Cloudflare or Turnstile account remains ask-first.

Those database credentials are local development defaults from `docker-compose.yml`. Change them before using Compose on a shared host.

Foundation migrations create `schema_migrations`. Identity migrations add Better Auth tables. FX migrations add the catalogue, rates, and snapshots. Ledger migrations add owner-scoped books and insert no sample data. Budgeting migrations add periods, envelopes, allocations, tags, and watchlists and insert no sample budgets. Planning migrations add owner-scoped bills, occurrences, goals, contributions, loans, and loan payments and insert no sample schedules. Investments migrations add owner-scoped portfolios, securities, prices, lots, and benchmark series and insert no sample holdings. Business migrations add owner-scoped profiles, account links, clients, invoices, mileage, and tax-rate tables and insert no sample clients. Intelligence migrations add owner-scoped merchants, aliases, rules, merchant links, category corrections, and health-score snapshots and insert no sample merchants or rules. Spreadsheet-import migrations allow `xls` and `xlsx` parser values and insert no sample batches. Third-party-migration migrations add migration batch and report tables and insert no sample batches. Recurrence-detect migrations add workspace-scoped dismissals and insert no sample dismissals. Loan-payoff migrations add workspace-scoped card payoff terms and insert no sample terms.

This is not a production hardening guide. Backup and restore notes are in `docs/deployment/BACKUP-AND-RECOVERY.md`. Tested recovery belongs to `hardening`.

## Production container

Create a private `.env.production` file with `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `MONVRA_BACKUP_KEY`, `BETTER_AUTH_URL`, and `MONVRA_OWNER_EMAIL`. Generate each secret separately with `openssl rand -hex 32`. Set `BETTER_AUTH_URL` to the public HTTPS origin served by a TLS reverse proxy forwarding to `127.0.0.1:8787`.

```bash
docker compose --env-file .env.production -f docker-compose.production.yml build
docker compose --env-file .env.production -f docker-compose.production.yml run --rm app node apps/api/dist/operations.js upgrade
docker compose --env-file .env.production -f docker-compose.production.yml up -d
```

The application and backup services use the same image. PostgreSQL and encrypted backups persist in named volumes. Only the application port is published, on loopback.

## Local operator recovery

Email reset is unavailable. There is no public HTTP operator-reset endpoint.

A person with local database access can recover a dogfood account from the API package. These commands talk to PostgreSQL directly. They are not exposed through the web app.

Unlock a temporary second-factor lockout:

```bash
DATABASE_URL=postgres://monvra:monvra@127.0.0.1:5432/monvra \
  pnpm --filter @monvra/api operator-recovery -- --email owner@example.com --unlock
```

Clear TOTP so the owner can enroll again after signing in with the password:

```bash
DATABASE_URL=postgres://monvra:monvra@127.0.0.1:5432/monvra \
  pnpm --filter @monvra/api operator-recovery -- --email owner@example.com --reset-totp
```

Set a new password without sending email. Pass the new password in the environment, not on the command line:

```bash
DATABASE_URL=postgres://monvra:monvra@127.0.0.1:5432/monvra \
  MONVRA_OPERATOR_PASSWORD='replace-with-a-new-password' \
  pnpm --filter @monvra/api operator-recovery -- --email owner@example.com --reset-password
```

These paths revoke sessions where needed. They do not send mail and they do not create a hosted reset page.
