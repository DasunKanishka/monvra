# Docker deployment

Local and self-hosted development uses Docker Compose with PostgreSQL. Cloudflare is not required.

```
docker compose up --build
curl -sS http://127.0.0.1:8787/health
```

The API reports `persistence: "up"` when PostgreSQL answers `SELECT 1`.

Foundation migrations create only `schema_migrations`. Ledger tables belong to the `ledger` module.

This is not a production hardening guide. Backup and restore testing belongs to `hardening`.
