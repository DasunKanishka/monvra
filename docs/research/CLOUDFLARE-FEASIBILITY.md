# Cloudflare feasibility

Date: 2026-12-26

The portable Docker container is the recommended deployment for the zero-cost pilot. Most operations ran in the local Workers runtime after build-time adaptations, but password hashing and several other operations used more CPU locally than the 10 ms allowed by Workers Free. Actual Budget migration failed in the local Worker. Cloudflare is therefore not ready for every existing feature. Nothing was deployed.

## Reproduction

```sh
pnpm --filter @monvra/api build:worker
pnpm --filter @monvra/api test:worker
```

The runtime check creates a separate database on the local PostgreSQL 16 server, migrates it, uses synthetic data, and drops that database afterwards. Set `MONVRA_CHECK_DATABASE_URL` to use another local test server. The harness is `apps/api/worker-check/` and is never deployed. It uses Wrangler 4.177.0, Miniflare, `nodejs_compat`, and compatibility date 2026-12-17. Pending files are kept in an in-memory store in this initial harness; persistent database storage is a later task.

## Dependency check

Wrangler 4.177.0 is pinned as a development dependency. Before adding it, a separate installation with install scripts disabled resolved 102 dependencies and `pnpm audit` reported no vulnerabilities. The 45 packages installed on macOS ARM64 declared MIT, MIT OR Apache-2.0, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, CC0-1.0, or LGPL-3.0-or-later. The LGPL package is the optional platform-specific Sharp libvips library, used only by the development tooling. The esbuild and workerd install scripts verify or locate platform binaries and can download a fallback binary if it is missing. Both tools worked without running those scripts, so the project installation also disabled scripts.

## Bundle and compatibility

| Build | Size |
| --- | --- |
| Initial Wrangler build of the unchanged application | 4,289.95 KiB; 741.43 KiB gzip |
| Adapted feasibility build, including fonts | 8,410,011 bytes; 1,722,014 bytes summed gzip |

Cloudflare currently lists a Worker size limit of 64 MiB for both Free and Paid plans. Both builds are below that limit.

- The initial bundle built but failed at startup because `createRequire` could not load `exceljs`. The feasibility build statically bundles ExcelJS and PDFKit.
- Wrangler selected the browser build of ExcelJS by default. XLSX import preview and XLSX report generation then hung and were cancelled. Using the Node build of ExcelJS fixed both.
- PDF generation works with the browser build of PDFKit after registering its standard fonts and supplying all existing report fonts as bundled data modules.
- Actual Budget migration failed. A direct diagnostic call to `decodeActualZip` raised `TypeError: Illegal constructor` when opening the SQLite database. The API returned 400 and created no migration preview. Use the container for this migration.
- Password hashing and its parameters are unchanged.

## Measurements

Each row is one sequential request with a small synthetic dataset.

| Operation | HTTP status | Duration (ms) | Local CPU (ms) | workerd memory (MiB) | Database queries | Status |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Registration | 200 | 137 | 110 | 204.5 | 8 | Awaiting hosted verification |
| Password sign-in | 200 | 96 | 70 | 206.1 | 5 | Awaiting hosted verification |
| TOTP enrollment | 200 | 109 | 80 | 209.4 | 9 | Awaiting hosted verification |
| TOTP verification | 200 | 50 | 20 | 212.2 | 11 | Awaiting hosted verification |
| Password sign-in with TOTP | 200 | 93 | 70 | 213.6 | 10 | Awaiting hosted verification |
| TOTP sign-in | 200 | 43 | 10 | 216.2 | 20 | Awaiting hosted verification |
| Create account | 200 | 48 | 20 | 218.1 | 19 | Awaiting hosted verification |
| Ledger posting | 200 | 44 | 20 | 219.3 | 19 | Awaiting hosted verification |
| CSV import preview | 200 | 43 | 10 | 220.1 | 19 | Awaiting hosted verification |
| CSV import commit | 200 | 58 | 20 | 221 | 29 | Awaiting hosted verification |
| XLSX import inspection | 200 | 60 | 30 | 223.5 | 7 | Awaiting hosted verification |
| XLSX import preview | 200 | 52 | 30 | 225.8 | 19 | Awaiting hosted verification |
| XLSX import commit | 200 | 58 | 30 | 226.1 | 29 | Awaiting hosted verification |
| PDF report | 200 | 134 | 200 | 238.2 | 17 | Awaiting hosted verification |
| XLSX report | 200 | 62 | 50 | 239.7 | 17 | Awaiting hosted verification |
| Account export | 200 | 94 | 20 | 238.7 | 83 | Awaiting hosted verification |
| Actual Budget migration preview | 400 | 38 | 20 | 234.6 | 9 | Unsupported in tested Worker |
| Actual Budget migration commit | Not run | — | — | — | — | Unsupported in tested Worker; preview failed |

CPU and memory were sampled from the local `workerd` process with `ps`. CPU readings are coarse, approximately 10 ms, and include runtime threads; PDF generation can use more than one thread, so its CPU time can exceed elapsed time. Memory is the resident memory of the entire local runtime process, including runtime overhead, and cannot be compared directly with Cloudflare's 128 MB per-isolate limit. Database queries count calls to the `pg` client, including transaction statements.

## Cloudflare limits and next checks

[Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/), retrieved 2026-12-26: Workers Free allows 10 ms CPU per request, 128 MB memory per isolate, and 50 subrequests per request. Opening a TCP socket counts as a subrequest; the query counts above are not themselves subrequest counts.

Registration, password sign-in, and PDF reports are the clearest CPU risks. Keep the existing password hashing strength. Larger imports, reports, and account exports may use substantially more resources than these small fixtures. Hosted CPU, isolate memory, and subrequest behaviour remain unverified until the owner authorises a deployment.
