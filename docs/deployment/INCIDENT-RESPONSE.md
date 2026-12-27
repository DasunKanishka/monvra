# Incident response

Use this procedure if credentials, sessions, the host, or financial data may have been compromised.

## 1. Contain the incident

1. Record when the incident was detected, what was observed, and which host and application version were running.
2. Stop public access. For Docker, stop the application and backup services:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml stop app backup
```

   For Cloudflare, block public access to the Worker through the Cloudflare account. Pause external backup jobs and disable the GitHub Actions backup workflow if it was enabled. Include any Compose override files normally used by the installation.
3. If an attacker may still control the host or a provider account, secure that account first and move recovery to a trusted machine.

## 2. Preserve evidence

Save relevant application, proxy, and provider logs to a restricted location. Before sharing logs, remove cookies, authorization headers, passwords, tokens, database URLs, and financial contents. Monvra request logs contain a request ID, route pattern, status, and duration. Do not upload logs or database contents to a public issue.

If the current database is available, create an encrypted backup and copy it to restricted storage. Preserve existing backups; do not delete the last valid backup.

## 3. Revoke sessions and API access

Connect to the affected database as a database administrator and run:

```sql
BEGIN;
DELETE FROM "session";
DELETE FROM "verification";
DELETE FROM "api_key";
UPDATE "webhook_endpoint"
   SET "disabledAt" = COALESCE("disabledAt", CURRENT_TIMESTAMP);
DELETE FROM "workspace_invitation";
COMMIT;
```

This signs everyone out, removes pending authentication challenges, revokes API keys, disables webhooks, and removes invitations. Confirm the database name before running it.

## 4. Rotate secrets

- Change the PostgreSQL administrator, migration-role, and application-role passwords with `ALTER ROLE ... PASSWORD` or interactive `\password` in `psql`. Update the private environment files or Worker secrets.
- Revoke and replace S3-compatible backup credentials, Turnstile secrets, and any compromised hosting or source-control tokens.
- After restoring access, the owner should change their password through the application. If the password cannot be changed there, use [local operator recovery](DOCKER-DEPLOYMENT.md#local-operator-recovery). Review and remove unfamiliar passkeys and reset TOTP if the second factor may be compromised.
- Recreate only the API keys and webhooks that are still needed. New webhooks receive new signing secrets.

`BETTER_AUTH_SECRET` encrypts stored TOTP secrets and backup codes. Monvra has no automatic migration for changing this secret. If it must be replaced because it was exposed, keep the application offline, save the old secret securely for existing backups, set a new random secret, and use the operator recovery command to reset TOTP. The owner must then enroll TOTP again and save new recovery codes. Verify sign-in before reopening access.

If `MONVRA_BACKUP_KEY` was exposed, generate a new independent key and create a new backup. Retain the old key securely until all backups encrypted with it have been retired. Treat copies of old backups available to an attacker as potentially exposed.

## 5. Recover and verify

1. Review ledger balances, recent transactions, account settings, API keys, and webhooks for unauthorised changes.
2. If data was altered, choose a backup from before the compromise and restore it into a separate empty database using [backup and recovery](BACKUP-AND-RECOVERY.md). Restored databases contain the API keys and webhooks that existed when the backup was made, so repeat the revocation steps on the restored database.
3. Reapply account deletions that occurred after the backup, and restore restricted database grants.
4. Fix the cause, deploy the corrected version only with the required authorisation, and check `/health/ready`, HTTPS, password and TOTP sign-in, balances, and owner-only access.
5. Create a new encrypted backup and re-enable scheduled backups.
6. Record the timeline, affected data, actions taken, and follow-up work. If personal data was exposed, obtain legal advice about any notification obligations.
