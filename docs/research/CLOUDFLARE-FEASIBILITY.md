# Cloudflare feasibility

Date: 2026-12-26

The portable Docker container is the recommended deployment for the zero-cost pilot. The deployable Worker runs the shared application with PostgreSQL. Most operations ran in the local Workers runtime, but password hashing and several other operations used more CPU locally than the 10 ms allowed by Workers Free. Actual Budget migration is unsupported on Workers. Cloudflare is therefore not ready for every existing feature. Nothing was deployed.

## Reproduction

```sh
pnpm --filter @monvra/api build:worker
pnpm --filter @monvra/api test:worker

# Include restoration between the local Worker and a built container image
MONVRA_CHECK_CONTAINER_IMAGE=monvra:production-check pnpm --filter @monvra/api test:worker
```

The runtime check creates a separate database on the local PostgreSQL 16 server, migrates it, uses synthetic data, and drops that database afterwards. Set `MONVRA_CHECK_DATABASE_URL` to use another local test server. The harness is `apps/api/worker-check/` and is never deployed. It uses Wrangler 4.177.0, Miniflare, `nodejs_compat`, and compatibility date 2026-12-17. The harness delegates application requests to the deployable Worker entry point, `apps/api/worker-runtime/index.ts`. Pending files are stored in PostgreSQL.

## Dependency check

Wrangler 4.177.0 is pinned as a development dependency. Before adding it, a separate installation with install scripts disabled resolved 102 dependencies and `pnpm audit` reported no vulnerabilities. The 45 packages installed on macOS ARM64 declared MIT, MIT OR Apache-2.0, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, CC0-1.0, or LGPL-3.0-or-later. The LGPL package is the optional platform-specific Sharp libvips library, used only by the development tooling. The esbuild and workerd install scripts verify or locate platform binaries and can download a fallback binary if it is missing. Both tools worked without running those scripts, so the project installation also disabled scripts.

## Bundle and compatibility

| Build | Size |
| --- | --- |
| Initial Wrangler build of the unchanged application | 4,289.95 KiB; 741.43 KiB gzip |
| Integrated Worker test build, including fonts | 8,106,130 bytes; 1,670,344 bytes summed gzip |

Cloudflare currently lists a Worker size limit of 64 MiB for both Free and Paid plans. Both builds are below that limit.

- The initial bundle built but failed at startup because `createRequire` could not load `exceljs`. The feasibility build statically bundles ExcelJS and PDFKit.
- Wrangler selected the browser build of ExcelJS by default. XLSX import preview and XLSX report generation then hung and were cancelled. Using the Node build of ExcelJS fixed both.
- PDF generation works with the browser build of PDFKit after registering its standard fonts and supplying all existing report fonts as bundled data modules.
- Actual Budget migration is unsupported. A direct diagnostic call to `decodeActualZip` raised `TypeError: Illegal constructor` when opening the SQLite database. The Worker returns 501 with `unsupported_feature` before storing or changing data and directs the user to the container. An existing pending Actual Budget migration remains stored if its commit is attempted on Workers. Firefly III migration preview and commit work on Workers.
- PDF reports embed Latin, Sinhala, and Tamil fonts bundled into the Worker.
- Webhooks use the same DNS and private-address checks as Node. The local Worker resolved a public hostname, delivered a signed webhook to a local test receiver, blocked private and metadata addresses, and did not follow redirects. Cloudflare documents `node:dns` support through DNS over HTTPS; each DNS request counts as a subrequest.
- The Worker disables Node debug logging for bundled libraries because Cloudflare enabled stream debug output that included uploaded spreadsheet contents.
- Password hashing and its parameters are unchanged.

## Measurements

Each row is one sequential request with a small synthetic dataset.

| Operation | HTTP status | Duration (ms) | Local CPU (ms) | workerd memory (MiB) | Database queries | Status |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Registration | 200 | 135 | 110 | 201.5 | 10 | Awaiting hosted verification |
| Password sign-in | 200 | 97 | 70 | 203.5 | 7 | Awaiting hosted verification |
| TOTP enrollment | 200 | 104 | 80 | 207 | 11 | Awaiting hosted verification |
| TOTP verification | 200 | 49 | 20 | 210 | 13 | Awaiting hosted verification |
| Password sign-in with TOTP | 200 | 98 | 70 | 211.5 | 12 | Awaiting hosted verification |
| TOTP sign-in | 200 | 52 | 20 | 214.5 | 22 | Awaiting hosted verification |
| Create account | 200 | 45 | 10 | 215.7 | 19 | Awaiting hosted verification |
| Ledger posting | 200 | 46 | 20 | 217 | 19 | Awaiting hosted verification |
| CSV import preview | 200 | 49 | 20 | 217.7 | 23 | Awaiting hosted verification |
| CSV import commit | 200 | 60 | 10 | 218.7 | 34 | Awaiting hosted verification |
| XLSX import inspection | 200 | 58 | 40 | 171.8 | 10 | Awaiting hosted verification |
| XLSX import preview | 200 | 57 | 20 | 174.1 | 23 | Awaiting hosted verification |
| XLSX import commit | 200 | 61 | 20 | 174.6 | 34 | Awaiting hosted verification |
| PDF report | 200 | 131 | 200 | 204.7 | 17 | Awaiting hosted verification |
| XLSX report | 200 | 70 | 50 | 206.3 | 17 | Awaiting hosted verification |
| Account export | 200 | 93 | 30 | 206.8 | 83 | Awaiting hosted verification |
| Actual Budget migration preview | 501 | 37 | 10 | 239.5 | 11 | Unsupported in tested Worker |
| Firefly III migration preview | 200 | 40 | 10 | 239.5 | 15 | Awaiting hosted verification |
| Firefly III migration commit | 200 | 54 | 10 | 239.9 | 38 | Awaiting hosted verification |
| Multilingual PDF report | 200 | 96 | 140 | 263.9 | 17 | Awaiting hosted verification |
| Webhook registration | 200 | 31 | 10 | 264 | 5 | Awaiting hosted verification |
| Webhook delivery | 200 | 57 | 10 | 264.5 | 34 | Awaiting hosted verification |
| Actual Budget migration commit | Not run | — | — | — | — | Unsupported in tested Worker; preview refused |

CPU and memory were sampled from the local `workerd` process with `ps`. CPU readings are coarse, approximately 10 ms, and include runtime threads; PDF generation can use more than one thread, so its CPU time can exceed elapsed time. Memory is the resident memory of the entire local runtime process, including runtime overhead, and cannot be compared directly with Cloudflare's 128 MB per-isolate limit. Database queries count calls to the `pg` client, including transaction statements.

## Cross-runtime restoration

An encrypted backup of the local Worker's synthetic database was restored into a separate database served by the production container image, running in test mode. The container read the restored accounts, required a new sign-in with the original password and TOTP, and committed a pending import. A backup of the container database was then restored into another empty database served by the local Worker. The Worker also required a new sign-in, read the account created by the container, and committed the remaining pending import. Financial records and pending files matched before and after each restoration.

## Cloudflare limits and next checks

[Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/), retrieved 2026-12-26: Workers Free allows 10 ms CPU per request, 128 MB memory per isolate, and 50 subrequests per request. Opening a TCP socket counts as a subrequest; the query counts above are not themselves subrequest counts.

Registration, password sign-in, and PDF reports are the clearest CPU risks. Keep the existing password hashing strength. Larger imports, reports, and account exports may use substantially more resources than these small fixtures. Hosted CPU, isolate memory, and subrequest behaviour remain unverified until the owner authorises a deployment.
