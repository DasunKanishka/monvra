# Backup and recovery

Status: foundation notes. Tested production recovery belongs to `hardening`.

The foundation database contains only `schema_migrations`. These commands are the documented local dump and restore path for PostgreSQL. They are not a claim that recovery has been independently tested.

## PostgreSQL dump

Official reference: https://www.postgresql.org/docs/current/backup-dump.html, retrieved 2026-12-23.

With Compose running:

```bash
docker compose exec -T db pg_dump -U monvra monvra > monvra-foundation.sql
```

`pg_dump` writes a consistent SQL dump to standard output.

## Encrypted backup command

Install PostgreSQL client tools at least as new as the database server and build the application. Set `DATABASE_URL` and a separate `MONVRA_BACKUP_KEY`, generated with `openssl rand -hex 32`. Store this key and `BETTER_AUTH_SECRET` separately from the backups.

```bash
node apps/api/dist/operations.js backup
```

The command streams a PostgreSQL custom-format dump through AES-256-GCM encryption and verifies the stored file before reporting success. Backups are stored in `MONVRA_BACKUP_DIR`, or `data/backups` by default. `MONVRA_BACKUP_MAX_BYTES` limits storage to 5 GiB by default. If a backup would exceed this limit, the command fails and keeps existing backups.

## Encrypted restore command

Create a separate empty PostgreSQL database. Set `DATABASE_URL` to the live database, `MONVRA_RESTORE_DATABASE_URL` to the new database, and `MONVRA_BACKUP_KEY` to the key used for the backup.

```bash
node apps/api/dist/operations.js restore --file /path/to/backup.mvbackup
```

The command verifies the encrypted backup before writing and refuses the live database or a non-empty target. Restoration, removal of sessions and pending authentication challenges, and verification of restored records occur in one transaction. After success, switch the application to the restored database using the original `BETTER_AUTH_SECRET`.

## Optional S3-compatible backup storage

Local filesystem storage is the default. To store encrypted backups remotely, create a private bucket and set `MONVRA_BACKUP_STORAGE=s3`, `MONVRA_S3_ENDPOINT` (HTTPS), `MONVRA_S3_REGION`, `MONVRA_S3_BUCKET`, `MONVRA_S3_ACCESS_KEY_ID`, and `MONVRA_S3_SECRET_ACCESS_KEY`. `MONVRA_S3_SESSION_TOKEN` is optional. Use credentials limited to this bucket. Requests use path-style URLs and store objects under `monvra/`.

Restore a remote backup with:

```bash
node apps/api/dist/operations.js restore --backup <stored-name>
```

## Scheduling, retention, and upgrades

Run `node apps/api/dist/operations.js schedule` in an always-running process. It checks at startup and every hour, creating one daily backup per UTC day. Failed attempts are retried after five minutes. Existing stored backups determine whether a backup is due after a restart.

For cron, store the operator settings in a file readable only by the operator, such as `/etc/monvra/backup.env`, with `chmod 600`. The following example assumes the file uses shell-compatible assignments:

```cron
17 * * * * cd /srv/monvra && set -a && . /etc/monvra/backup.env && set +a && /usr/bin/node apps/api/dist/operations.js backup --if-due
```

On macOS, create `~/Library/LaunchAgents/app.monvra.backup.plist` with the following content, replacing the paths. Create the referenced script with `chmod 700`; it should change to the Monvra directory, load the protected settings file, and execute `node apps/api/dist/operations.js backup --if-due`.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>app.monvra.backup</string>
  <key>ProgramArguments</key>
  <array><string>/Users/you/bin/monvra-backup</string></array>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
```

Load it with `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/app.monvra.backup.plist`.

The GitHub Actions workflow `.github/workflows/backup.yml` is disabled unless the repository variable `MONVRA_BACKUP_ENABLED` is `true`. Configure the secrets named in that workflow and use a private S3-compatible bucket. GitHub runs scheduled workflows only from the default branch. Enabling this workflow is a separate operator action.

After each new backup is verified, retention keeps the latest backup from each of the seven most recent days with backups, the latest from each of the four most recent ISO weeks, and the three most recent pre-upgrade backups. Manual backups count as daily backups. Unrecognised files are preserved.

Before changing the application version, run:

```bash
node apps/api/dist/operations.js upgrade
```

An empty database is initialised directly. An existing database with pending migrations is backed up first, and the upgrade stops if that backup fails. Production startup does not apply migrations and refuses application traffic while migrations are pending.

## PostgreSQL restore

Create an empty database, then restore with `psql`. Stop the API first if you are replacing the live Compose database.

```bash
docker compose exec -T db psql -X -U monvra -d postgres -c 'DROP DATABASE IF EXISTS monvra;'
docker compose exec -T db psql -X -U monvra -d postgres -c 'CREATE DATABASE monvra TEMPLATE template0;'
docker compose exec -T db psql -X -U monvra -d monvra --set ON_ERROR_STOP=on < monvra-foundation.sql
```

A restore of a later ledger database must keep debit and credit totals intact. Do not treat a partial restore as success.

## Cloudflare D1

D1 Time Travel on Free is 7 days and restores in place. That is not an independent backup. After cloud deploy is authorised, export D1 data in addition to Time Travel.

Source: `docs/research/FREE-INFRASTRUCTURE.md`.

## Files

Local files use the filesystem adapter. Cloud files use R2 after authorisation. Foundation does not store statements or reports yet.

## What is not claimed

- Bank-grade durability
- Automated off-site backups
- Tested disaster recovery
- Multi-device conflict-free sync
