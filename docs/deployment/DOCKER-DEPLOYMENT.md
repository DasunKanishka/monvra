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

Those database credentials are local development defaults from `docker-compose.yml`. Change them before using Compose on a shared host. Compose does not read `.env.local`.

Foundation migrations create only `schema_migrations`. Ledger tables belong to the `ledger` module.

This is not a production hardening guide. Backup and restore notes are in `docs/deployment/BACKUP-AND-RECOVERY.md`. Tested recovery belongs to `hardening`.
