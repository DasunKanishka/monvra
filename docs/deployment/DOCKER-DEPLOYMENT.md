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

Use the production container below for the private pilot. Encrypted backup and restore instructions are in [backup and recovery](BACKUP-AND-RECOVERY.md).

## Production container

The production image serves the built web app, PWA assets, API, and health endpoints from one origin. It runs as a non-root user with a read-only root filesystem.

Create a private `.env.production` file with `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `MONVRA_BACKUP_KEY`, `BETTER_AUTH_URL`, and `MONVRA_OWNER_EMAIL`. Generate each secret separately with `openssl rand -hex 32`. Set `BETTER_AUTH_URL` to the public HTTPS origin served by a TLS reverse proxy forwarding to `127.0.0.1:8787`.

```bash
MONVRA_SOURCE_COMMIT=$(git rev-parse HEAD) docker compose --env-file .env.production -f docker-compose.production.yml build
docker compose --env-file .env.production -f docker-compose.production.yml run --rm app node apps/api/dist/operations.js upgrade
docker compose --env-file .env.production -f docker-compose.production.yml up -d
```

Set `.env.production` to mode `600`. Save `BETTER_AUTH_SECRET` and `MONVRA_BACKUP_KEY` in a password manager separately from backups. `MONVRA_PORT` optionally changes the published loopback port from 8787.

`/health` reports liveness. `/health/ready` returns 503 if PostgreSQL is unavailable or migrations are pending. Register with `MONVRA_OWNER_EMAIL` and enroll TOTP immediately. Production refuses other registrations and household invitations until legal review.

The application and backup services use the same image. PostgreSQL and encrypted backups persist in named volumes. Only the application port is published, on loopback.

### Source link

The licence requires a deployed copy to offer its users the source of the version they are using. The app shell shows a source link and the commit the image was built from.

- The image contains no Git checkout, so pass the commit as `MONVRA_SOURCE_COMMIT`, as the build command above does. It must be the full commit hash. Without it the link points to the repository and shows no version.
- Build from a clean checkout of a commit that is published. With no other setting, the link points to that commit in `https://github.com/DasunKanishka/monvra`.
- If you changed the code, publish your version and add `MONVRA_SOURCE_URL` to `.env.production` with the address of your source. The link then uses that address as written.

Both values are fixed when the image is built. Changing them needs a rebuild.

## HTTPS and free hostnames

Point a hostname to the Docker host and open ports 80 and 443. A free dynamic DNS hostname, such as one from [Duck DNS](https://www.duckdns.org/), avoids buying a domain. Render and Cloudflare also provide free hostnames; see [cloud deployment](CLOUD-DEPLOYMENT.md).

Install Caddy on the Docker host and create a `Caddyfile`:

```caddyfile
monvra.example.duckdns.org {
    reverse_proxy 127.0.0.1:8787
}
```

Caddy obtains and renews HTTPS certificates automatically. Validate and reload the configuration on the host:

```bash
caddy validate --config /etc/caddy/Caddyfile
caddy reload --config /etc/caddy/Caddyfile
```

Set `BETTER_AUTH_URL` to the same HTTPS origin. Keep PostgreSQL unpublished. If Caddy connects through the Docker bridge, the container sees the bridge gateway address. To use forwarded client addresses for rate limiting, set `MONVRA_TRUSTED_PROXIES` to only the address or narrow CIDR from which that proxy connects, by adding it to the `app` environment in a Compose override. Leave it unset if the proxy address is unknown; Monvra then ignores forwarded headers and clients behind the proxy share the proxy's rate-limit address.

## Upgrades and rollback

Record the current Git commit and retain the current image before upgrading:

```bash
docker tag monvra:production monvra:previous
docker compose --env-file .env.production -f docker-compose.production.yml \
  exec -T app node apps/api/dist/operations.js backup
```

Stop application writes, build the new version, run its upgrade command, and start it:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml stop app backup
docker compose --env-file .env.production -f docker-compose.production.yml build
docker compose --env-file .env.production -f docker-compose.production.yml \
  run --rm app node apps/api/dist/operations.js upgrade
docker compose --env-file .env.production -f docker-compose.production.yml up -d
```

With separate roles, use the migration-role upgrade command below and include the roles override in all service commands. If pending migrations exist, the upgrade creates and verifies another encrypted backup before changing the database. A failed backup stops the upgrade.

To roll back, stop the application and backup services. If the previous application is compatible with the current database schema, restore the previous image tag and start it without rebuilding:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml stop app backup
docker tag monvra:previous monvra:production
```

Check out the previous version in a separate working directory, or otherwise ensure the Compose files match that version. Then start it:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml up -d --no-build
```

If the schema is incompatible, use the previous version to restore its pre-upgrade backup into a separate empty database. Reapply any later account deletions and switch both services to the restored database as described in [backup and recovery](BACKUP-AND-RECOVERY.md). Preserve the newer database until the owner has recovered any transactions entered after that backup. Do not use `docker compose down -v` during an upgrade or rollback; it deletes the named volumes.

## Separate database roles

The default production Compose file uses the PostgreSQL administrator for both upgrades and application requests. To separate these permissions, use a database administrator to create two login roles before the first upgrade. Connect to the `monvra` database:

```sql
CREATE ROLE monvra_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE monvra_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
\password monvra_migrator
\password monvra_app

REVOKE ALL ON DATABASE monvra FROM PUBLIC;
GRANT CONNECT ON DATABASE monvra TO monvra_migrator, monvra_app;

ALTER SCHEMA public OWNER TO monvra_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO monvra_app;

ALTER DEFAULT PRIVILEGES FOR ROLE monvra_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO monvra_app;
ALTER DEFAULT PRIVILEGES FOR ROLE monvra_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO monvra_app;
```

Use long, random hexadecimal passwords. The migration role owns the schema and runs upgrades. The application role can read and write application data but cannot create schemas or roles.

Create a private `.env.migration` file with mode `600` containing `DATABASE_URL=postgres://monvra_migrator:<migration-password>@db:5432/monvra`. Run each upgrade with the migration role:

```bash
(
  set -a
  . ./.env.migration
  set +a
  docker compose --env-file .env.production -f docker-compose.production.yml \
    run --rm -e DATABASE_URL \
    app node apps/api/dist/operations.js upgrade
)
```

After the first upgrade, connect as the migration role and restrict the reference tables:

```sql
REVOKE INSERT, UPDATE, DELETE ON TABLE public.schema_migrations, public.currency FROM monvra_app;
```

Add `MONVRA_APP_DB_PASSWORD` to `.env.production` and create `docker-compose.roles.yml`:

```yaml
services:
  app:
    environment:
      DATABASE_URL: postgres://monvra_app:${MONVRA_APP_DB_PASSWORD:?Set MONVRA_APP_DB_PASSWORD}@db:5432/monvra
  backup:
    environment:
      DATABASE_URL: postgres://monvra_app:${MONVRA_APP_DB_PASSWORD:?Set MONVRA_APP_DB_PASSWORD}@db:5432/monvra
```

Start the services with both Compose files:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml \
  -f docker-compose.roles.yml up -d
```

The backup service can use the same application role because it reads all tables, expires temporary files, and records backup status. Keep the migration credentials out of the running application and backup services.

For an existing database, create the roles and grants above, then transfer the existing objects before switching services. Stop the application and backup services and take a backup first. Run this as the database administrator:

```sql
DO $$
DECLARE object record;
BEGIN
  FOR object IN
    SELECT c.relname, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S', 'v', 'm')
  LOOP
    IF object.relkind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE public.%I OWNER TO monvra_migrator', object.relname);
    ELSIF object.relkind = 'v' THEN
      EXECUTE format('ALTER VIEW public.%I OWNER TO monvra_migrator', object.relname);
    ELSIF object.relkind = 'm' THEN
      EXECUTE format('ALTER MATERIALIZED VIEW public.%I OWNER TO monvra_migrator', object.relname);
    ELSE
      EXECUTE format('ALTER TABLE public.%I OWNER TO monvra_migrator', object.relname);
    END IF;
  END LOOP;
  FOR object IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO monvra_migrator', object.signature);
  END LOOP;
END;
$$;
```

Then grant access to existing objects as the migration role. Run these grants again after restoring a backup, because restoration does not preserve owners or grants:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO monvra_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO monvra_app;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.schema_migrations, public.currency FROM monvra_app;
```

Restore into a separate empty database using the migration role, after giving that role ownership of the target database's `public` schema. Configure the same default privileges in the target database.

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
