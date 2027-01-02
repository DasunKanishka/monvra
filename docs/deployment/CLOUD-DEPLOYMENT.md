# Cloud deployment

Status: prepared and tested locally. Nothing in this repository has been deployed.

Both cloud runtimes use PostgreSQL 16 or a compatible newer version. The portable Docker container is recommended for the zero-cost pilot. Cloudflare Workers run the same application, but Actual Budget migration is unsupported there, and password hashing and several other operations exceeded the Workers Free CPU allowance in local measurements. See [Cloudflare feasibility](../research/CLOUDFLARE-FEASIBILITY.md).

Creating an account, deploying, buying a domain, or enabling a paid plan requires the owner's explicit authorisation. Keep the pilot's recurring cost at USD 0 / LKR 0.

## Free hosting options

Limits retrieved from official documentation on 2026-12-26. Providers can change these terms; check them again before deploying. No free host is guaranteed to remain available.

| Option | Free allowance and limitations |
| --- | --- |
| Cloudflare Workers Free | 100,000 requests/day, 10 ms CPU per request, 128 MB memory per isolate, 50 subrequests per request, 64 MiB Worker size. Free `*.workers.dev` hostname. The current configuration runs the Worker before serving assets, so asset requests also invoke the Worker. |
| Neon Free PostgreSQL | 100 CU-hours per project per month, 1 GB PostgreSQL storage per project, 5 GB egress per project per month. Compute suspends after 5 minutes of inactivity. Point-in-time history is up to 6 hours. Restoring into a second database requires enough free storage for both copies. |
| Render Free | Free `*.onrender.com` hostname and managed HTTPS. Web service sleeps after 15 minutes without inbound traffic and takes about a minute to restart. Local filesystem is lost on restart, sleep, or redeploy. 750 free instance hours per workspace per month. Render Free PostgreSQL expires after 30 days. |
| Oracle Cloud Always Free | Up to two AMD micro instances, or Ampere A1 capacity equivalent to 2 OCPUs and 12 GB memory for Always Free tenancies, plus 200 GB block storage. Oracle can reclaim idle instances. Requires a hostname and TLS reverse proxy. |

Sources: [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Neon plans](https://neon.com/docs/introduction/plans), [Render Free](https://render.com/docs/free), [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Further comparisons are in [free infrastructure research](../research/FREE-INFRASTRUCTURE.md).

## Configuration

Production requires:

| Setting | Value |
| --- | --- |
| `MONVRA_ENV` | `production` |
| `DATABASE_URL` | Remote PostgreSQL connection with a strong password. Monvra verifies the database server's TLS certificate. Use a direct connection for migrations and backups. |
| `BETTER_AUTH_SECRET` | Random secret generated with `openssl rand -hex 32`. |
| `BETTER_AUTH_URL` | Public HTTPS origin, without a path, such as `https://monvra.<account>.workers.dev`. Authentication origins and passkeys use this origin. |
| `MONVRA_OWNER_EMAIL` | The only email allowed to register. Production allows one user and blocks household invitations until legal review. |

`TURNSTILE_SECRET_KEY` and `TURNSTILE_SITE_KEY` are optional and must be set together. Leave `MONVRA_PRIVATE_DATABASE` unset for remote databases. Store secrets in the host's secret settings. Save `BETTER_AUTH_SECRET` and the separate `MONVRA_BACKUP_KEY` in a password manager.

## Cloudflare Workers

1. After authorisation, create a Neon Free project with PostgreSQL 16 or later. Optionally create the separate database roles described in [Docker deployment](DOCKER-DEPLOYMENT.md#separate-database-roles).
2. Build the application and initialise the database from the operator's machine. Load the migration role's settings from a private file:

```bash
pnpm install --frozen-lockfile
pnpm build
(
  set -a
  . ./.env.operator
  set +a
  node apps/api/dist/operations.js upgrade
)
pnpm --filter @monvra/api build:worker
```

`pnpm build` reads the commit from the Git checkout and shows it beside the app's source link. Build from a clean checkout of a published commit; otherwise the app marks the version as having local changes. See [source link](DOCKER-DEPLOYMENT.md#source-link).

`.env.operator` should contain `MONVRA_ENV=production`, the migration `DATABASE_URL`, `MONVRA_BACKUP_KEY`, `BETTER_AUTH_SECRET`, and the backup storage settings. Set its permissions to `600`.

3. Store the Worker secrets. Each command prompts for the value:

```bash
pnpm --filter @monvra/api exec wrangler secret put DATABASE_URL --config ../../wrangler.jsonc
pnpm --filter @monvra/api exec wrangler secret put BETTER_AUTH_SECRET --config ../../wrangler.jsonc
pnpm --filter @monvra/api exec wrangler secret put BETTER_AUTH_URL --config ../../wrangler.jsonc
pnpm --filter @monvra/api exec wrangler secret put MONVRA_OWNER_EMAIL --config ../../wrangler.jsonc
```

Use the application role for the Worker's `DATABASE_URL`. If the Worker does not exist yet, Wrangler may offer to create it; continue only with the authorised deployment.

4. Deploy the authorised version:

```bash
pnpm --filter @monvra/api exec wrangler deploy --config ../../wrangler.jsonc
```

The Worker serves the API and the built web app from the same origin over Cloudflare HTTPS. It needs neither D1 nor R2. Pending imports are stored in PostgreSQL.

Hyperdrive is optional. Add a `HYPERDRIVE` binding and set `MONVRA_HYPERDRIVE_CACHING_DISABLED` to `true` only after disabling caching on that Hyperdrive configuration. The Worker refuses a Hyperdrive binding without this confirmation.

The hourly Worker cron at minute 17 expires abandoned pending files. It does not create database backups. Configure an external daily backup using cron or macOS on the owner's computer, or the disabled-by-default GitHub Actions workflow, as described in [backup and recovery](BACKUP-AND-RECOVERY.md). Store cloud backups independently of the application host, either in a private S3-compatible bucket or on the owner's computer. Check the storage provider's billing terms before enabling it; Cloudflare R2 can charge for usage above its free allowance.

## Portable cloud container

Build the image with:

```bash
docker build -f apps/api/Dockerfile --build-arg MONVRA_SOURCE_COMMIT=$(git rev-parse HEAD) -t monvra .
```

The build argument sets the commit shown beside the app's source link. A host that builds the image itself must be given the same build argument. See [source link](DOCKER-DEPLOYMENT.md#source-link).

On Render, choose a free web service using Docker, with Dockerfile path `apps/api/Dockerfile` and the repository root as the build context. Set the production settings above, connect to an external PostgreSQL database such as Neon Free, and use `/health/ready` as the health check. Render supplies `PORT`, which the container honours. Set `BETTER_AUTH_URL` to the service's assigned HTTPS origin.

On Oracle Cloud or another virtual machine, install Docker and use the production Compose configuration and HTTPS instructions in [Docker deployment](DOCKER-DEPLOYMENT.md).

Run the upgrade command from the operator's machine before starting a new version. For hosts that sleep, schedule backups externally and store them outside the host. The single container needs no persistent application disk when it uses external PostgreSQL and external backups.

## Upgrade and rollback

1. Record the current Git commit and Worker version or container image.
2. Build the new version and run `node apps/api/dist/operations.js upgrade` with the migration credentials. If migrations are pending on an existing database, this creates and verifies an encrypted pre-upgrade backup first. If the backup fails, the upgrade stops.
3. After authorisation, deploy the new Worker or container. Check `/health/ready`, password and TOTP sign-in, ledger posting, and reports.

To roll back Cloudflare, inspect previous versions and use the authorised rollback command:

```bash
pnpm --filter @monvra/api exec wrangler deployments list --config ../../wrangler.jsonc
pnpm --filter @monvra/api exec wrangler rollback --config ../../wrangler.jsonc
```

For a cloud container, deploy the previous image. If the database schema changed incompatibly, stop writes, restore the pre-upgrade backup into a new empty database using the version compatible with that backup, reapply later account deletions, and switch the previous application version to that database. Record any transactions made after the backup so the owner can re-enter them.

## Hosted checks

After an authorised deployment, verify public HTTPS and security headers, owner-only registration, TOTP and passkeys, blocked invitations, ledger and import flows, report downloads, backup scheduling, and Worker CPU, memory, and subrequest usage. These hosted checks remain pending. Local results are recorded in [deployment verification](VERIFICATION.md).
