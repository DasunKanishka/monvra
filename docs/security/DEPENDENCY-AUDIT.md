# Dependency and secret audit

Date: 2026-12-26

## Audit results

| Audit | Before fixes | After fixes |
| --- | --- | --- |
| `pnpm audit --prod` | 1 high, 1 moderate | No known vulnerabilities |
| `pnpm audit` | 1 high, 4 moderate | 3 moderate |

## Resolved findings

| Package | Advisory | Resolution |
| --- | --- | --- |
| `unzipper` 0.10.14 through ExcelJS | High: [GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464), path traversal when extracting ZIP files | Pinned override to `unzipper` 0.12.5 (MIT) |
| `uuid` 8.3.2 through ExcelJS | Moderate: [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq), missing bounds check in v3, v5, and v6 | Pinned override to `uuid` 11.1.1 (MIT) |

ExcelJS uses `unzipper` in its streaming workbook reader and uses only `uuid` v4. Monvra's spreadsheet imports and report downloads passed their existing tests after these overrides. The new transitive packages `fs-extra`, `jsonfile`, and `universalify` are MIT licensed.

## Licence finding

`buffers` 0.1.1 previously entered through ExcelJS, `unzipper`, and `binary`, and declared no licence. Updating `unzipper` removed that dependency chain. `buffers` is no longer present in `pnpm-lock.yaml`.

## Deferred findings

All remaining findings are in development dependencies used by `vite-plugin-pwa` and `workbox-build` to build the web app's service worker.

| Package | Advisory | Available fix |
| --- | --- | --- |
| `minimatch` 10.2.6 | Moderate: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), denial of service through pattern amplification | 11.0.1 or later |
| `minimatch` 10.2.6 | Moderate: [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), incorrect escaped patterns | 11.0.8 or later |
| `glob` 11.1.0 | Moderate: [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), cancellation bypass | 13.0.7 or later |

These packages process patterns from the project's own build configuration. Application users cannot supply glob patterns to them, and they are not included in the production dependency audit. The fixed versions are major upgrades outside the ranges declared by `workbox-build` 7.4.1 (`glob` ^11.0.1) and `glob` 11.1.0 (`minimatch` ^10.1.1). Forcing those upgrades could break the service-worker build. The mitigation is to build only trusted project configuration. Review by 2027-01-26, or sooner if `vite-plugin-pwa` or Workbox publishes an update.

## Secret scan

Date: 2026-12-27

gitleaks 8.30.1 scanned every commit reachable from all Git refs (220 commits). It reported 8 findings, all under the `generic-api-key` rule and all the same value: a made-up 32-character authentication secret that seven API test files hard-coded so that production-mode tests would pass configuration validation. GitGuardian reported the same occurrences on the pull request from `develop` to `master`.

That value was never a credential. It does not match the local authentication secret, which was not found in tracked files or Git history. The only tracked or historical environment file is `.env.example`, which contains keys only. GitGuardian also reported the `${POSTGRES_PASSWORD:?...}` references in `docker-compose.production.yml`. Those are variable substitutions and hold no value.

The tests now generate that secret and their database password when they run. The eight occurrences remain in Git history, so `.gitleaksignore` lists each one by fingerprint. With that file, the scan reports no findings.

The scan recorded here on 2026-12-26 used hand-written patterns and ran before those test values were added, so it did not report them. gitleaks now scans staged changes in a pre-commit hook and every commit in CI (`.github/workflows/secret-scan.yml`).
