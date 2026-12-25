# Migration library check

Status: recorded for `third-party-migration` Task 1  
Retrieved: 2026-12-25  
Module: `third-party-migration`

Task 1 recorded the licence check before any zip or SQLite dependency was added. Task 5 added `fflate@0.8.4` to `@monvra/api`. Domain stays free of those libraries.

## Chosen zip package

`fflate` version `0.8.4`, MIT licence.

Sources:

- Licence text: https://raw.githubusercontent.com/101arrowz/fflate/master/LICENSE, retrieved 2026-12-25. MIT.
- Package metadata: https://raw.githubusercontent.com/101arrowz/fflate/master/package.json, retrieved 2026-12-25. `"license": "MIT"`, `"version": "0.8.4"`.
- Official unzip docs: https://raw.githubusercontent.com/101arrowz/fflate/master/docs/functions/unzipSync.md, retrieved 2026-12-25. `unzipSync(data, opts?)` returns the decompressed files. A `filter` can skip files by name or original size.
- Latest tagged release: https://github.com/101arrowz/fflate/releases, retrieved 2026-12-25. `v0.8.4`.
- npm registry page: https://www.npmjs.com/package/fflate, retrieved 2026-12-25. Version `0.8.4`, MIT.

MIT is compatible with `AGPL-3.0-or-later`. The API may add this package at Task 5 after the domain checkpoint. Domain stays free of the library.

Node 22 `node:zlib` documents gzip and deflate inflate. It does not document ZIP archive extraction.

Sources:

- Node 22 zlib: https://nodejs.org/docs/latest-v22.x/api/zlib.html, retrieved 2026-12-25. `zlib.unzip` and `createUnzip` decompress gzip or deflate streams.

## Chosen SQLite reader

Node.js built-in `node:sqlite`, no extra package.

Sources:

- Node 22 SQLite: https://nodejs.org/docs/latest-v22.x/api/sqlite.html, retrieved 2026-12-25. `DatabaseSync` opens a database file. `readOnly: true` opens read-only and fails if the file does not exist. `prepare(sql).all()` reads rows.
- Project engines require Node `>=22.12.0`. Docker uses `node:22-alpine`. SQLite left the `--experimental-sqlite` flag in Node 22.13.0 and remains Stability 1.1 Active development.

The API may open extracted `db.sqlite` bytes by writing a temporary file, reading the needed tables, and deleting that file. Domain stays free of `node:sqlite`.

## Considered and not chosen

`jszip` `3.10.2` is dual-licensed MIT or GPL-3.0-or-later and documents `loadAsync`. It was not chosen because `fflate` is MIT-only, currently released, and documents unzip plus a size filter.

Sources:

- Licence: https://github.com/Stuk/jszip/blob/main/LICENSE.markdown, retrieved 2026-12-25.
- loadAsync: https://stuk.github.io/jszip/documentation/api_jszip/load_async.html, retrieved 2026-12-25. Password-protected and multi-volume zips are unsupported.

`sql.js` is MIT and can open a SQLite file in memory. It was not chosen because Node 22 already documents `node:sqlite`.

Sources:

- Licence: https://github.com/sql-js/sql.js/blob/master/LICENSE, retrieved 2026-12-25.
- Project: https://sql.js.org/, retrieved 2026-12-25.

`better-sqlite3` is MIT and documents `readonly: true`. It was not chosen because it is a native addon and Node 22 already documents `node:sqlite`.

Sources:

- Project: https://github.com/WiseLibs/better-sqlite3, retrieved 2026-12-25.
- API: https://github.com/WiseLibs/better-sqlite3/blob/HEAD/docs/api.md, retrieved 2026-12-25.

## Amount and date sources

- Actual API amounts: https://actualbudget.org/docs/api/reference/, retrieved 2026-12-25. A currency amount is an integer multiplied by 100, whatever the currency.
- Actual export zip: https://actualbudget.org/docs/api/reference/, retrieved 2026-12-25. An Actual export is a zip containing `db.sqlite` and `metadata.json`.
- Firefly export docs: https://docs.firefly-iii.org/tutorials/firefly-iii/exporting-data/, retrieved 2026-12-25. Firefly exports CSV files. Transactions CSV is the UI export. Companion CSVs are documented for the CLI.
- Firefly transaction CSV columns: https://github.com/firefly-iii/firefly-iii/blob/main/app/Support/Export/ExportDataGenerator.php, retrieved 2026-12-25. Headers include `type`, `currency_code`, `amount`, `date`, `source_name`, `destination_name`, `category`, `budget`, `bill`, `tags`, and `notes`.

## Maintenance caveat

`node:sqlite` is still Stability 1.1 on Node 22. If a later check finds it unusable on the Docker Node 22 image, this module stops rather than switching to an unverified SQLite reader.
