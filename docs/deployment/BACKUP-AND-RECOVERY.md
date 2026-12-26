# Backup and recovery

Monvra creates encrypted full-database backups of PostgreSQL, including identity, all financial modules, and pending files stored in the database. Local restore drills have recovered synthetic installations and allowed the owner to sign in again. See [deployment verification](VERIFICATION.md).

## Encrypted backup command

Install PostgreSQL client tools at least as new as the database server and build the application. Set `DATABASE_URL` and a separate `MONVRA_BACKUP_KEY`, generated with `openssl rand -hex 32`. Save both `MONVRA_BACKUP_KEY` and `BETTER_AUTH_SECRET` in a password manager, separately from the backups, and keep a second protected copy of the password manager recovery information. Losing the backup key makes backups unreadable. Losing `BETTER_AUTH_SECRET` prevents decryption of TOTP data. Neither secret is included in a backup. Keep an older backup key until every backup encrypted with it has expired or been deleted.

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

## Production Compose backup and restore

These commands use the default production Compose configuration. If you use separate database roles, include `-f docker-compose.roles.yml` in every Compose command and use the migration role for restoration, as described in [Docker deployment](DOCKER-DEPLOYMENT.md#separate-database-roles).

```bash
docker compose --env-file .env.production -f docker-compose.production.yml \
  exec -T app node apps/api/dist/operations.js backup
docker compose --env-file .env.production -f docker-compose.production.yml \
  exec -T app node apps/api/dist/operations.js status
docker compose --env-file .env.production -f docker-compose.production.yml \
  exec -T app ls /var/lib/monvra/backups
```

Copy the encrypted backup to another device or provider. Replace `BACKUP_NAME` with the name printed by the backup command:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml \
  cp app:/var/lib/monvra/backups/BACKUP_NAME ./BACKUP_NAME
```

Create a separate empty database:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml \
  exec -T db createdb -U monvra monvra_restored
```

Create `.env.restore` with mode `600`, containing `MONVRA_RESTORE_DATABASE_URL=postgres://monvra:<database-password>@db:5432/monvra_restored`. Restore the stored backup:

```bash
(
  set -a
  . ./.env.restore
  set +a
  docker compose --env-file .env.production -f docker-compose.production.yml \
    run --rm --no-deps -e MONVRA_RESTORE_DATABASE_URL \
    app node apps/api/dist/operations.js restore --backup BACKUP_NAME
)
```

If the original host was lost, run the same restore command from a built checkout on another machine with PostgreSQL client tools, using the copied encrypted file and `--file`. Set `DATABASE_URL` to the former live database URL and `MONVRA_RESTORE_DATABASE_URL` to a new empty database. The former live database may be unavailable.

Before switching traffic, reapply later account deletions as described below. If using separate roles, reapply the application grants. To switch the default Compose installation, create `docker-compose.restored.yml`:

```yaml
services:
  app:
    environment:
      DATABASE_URL: postgres://monvra:${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD}@db:5432/monvra_restored
  backup:
    environment:
      DATABASE_URL: postgres://monvra:${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD}@db:5432/monvra_restored
```

With separate roles, change the database name in the existing `docker-compose.roles.yml` instead. Stop the application and backup services, then start them against the restored database:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml stop app backup
docker compose --env-file .env.production -f docker-compose.production.yml \
  -f docker-compose.restored.yml up -d --no-build app backup
```

Keep using the override file for subsequent commands. For Cloudflare, update the Worker's `DATABASE_URL` secret to the restored database. Use the original `BETTER_AUTH_SECRET`, check `/health/ready`, sign in with the password and TOTP, and compare account balances and recent transactions. Keep the original database until verification is complete.

The same encrypted backup can move an installation between Docker and Cloudflare Workers because both use PostgreSQL. Workers themselves do not run `pg_dump`; use the container image or a built checkout on an operator machine.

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

Check backup health with:

```bash
node apps/api/dist/operations.js status
```

The production owner sees a warning when the latest backup failed or no successful backup exists within 36 hours. The warning clears after a successful backup.

## Deleted data and later account deletions

Deleted personal data remains in encrypted backups until those backups expire, normally within about five weeks. Retention is based on days and weeks that contain backups, so an installation that stops creating backups can retain older files for longer. Copies that the owner saves to another device or provider are under the owner's control; delete those copies according to the owner's own retention policy.

Monvra does not keep a separate deletion log. Whenever an account is deleted, record the deleted user's ID and the deletion time in a private, encrypted operator record stored separately from the backups. Keep that record at least as long as backups containing the account remain.

Before opening a restored database to users:

1. Keep the application, backup service, and external backup jobs stopped or pointed away from the restored database.
2. Identify every account deleted after the selected backup was created.
3. Connect to the restored database as its administrator and confirm each user's ID.
4. In one transaction, delete the restored user. For the owner-only pilot, the following removes the user and dependent records through database cascades:

```sql
BEGIN;
DELETE FROM "user" WHERE id = 'deleted-user-id';
SELECT count(*) FROM "user" WHERE id = 'deleted-user-id';
COMMIT;
```

5. If the user belonged to a household with other members, first resolve that household as the application requires: transfer or delete households owned by the user, and preserve other members' records. If a foreign key prevents deletion, roll back and resolve the dependent records before retrying.
6. Confirm that the user and their personal accounts, pending files, sessions, and API keys are absent. Remove any legacy filesystem copies of that user's pending files if the installation still has them.
7. Only then switch the application to the restored database and create a new encrypted backup.

If the deleted user was the production owner, the restored installation will have no owner account. Production registration remains limited to the configured owner email.

## Recovery drill

Perform a restore drill before the pilot and periodically afterwards, using a separate empty database and without switching the live application. Restore the latest backup, check that the command reports `restored`, and start a separate application instance against that database with outbound webhooks disabled. Sign in with the original password and TOTP, compare balances, and record the date and result. Remove only the separate drill database afterwards.

## Legacy files

Production stores pending import and migration files in the private PostgreSQL `temporary_files` table on both runtimes, so database backups include them. Local development can still use filesystem files. The upgrade command copies and verifies existing local pending files before removing the originals. The earlier D1 and R2 adapters remain in the repository but are not used by the current production deployments.
