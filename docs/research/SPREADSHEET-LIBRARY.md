# Spreadsheet library check

Status: recorded for `spreadsheet-import` Task 1  
Retrieved: 2026-12-25  
Module: `spreadsheet-import`

Task 1 recorded the licence check before any spreadsheet dependency was added. Task 5 later added `exceljs@4.4.0` to `@monvra/api`. Domain stays free of the library.

## Chosen package

`exceljs` version `4.4.0`, MIT licence.

Sources:

- Licence text: https://raw.githubusercontent.com/exceljs/exceljs/master/LICENSE, retrieved 2026-12-25. SPDX: MIT.
- Package metadata: https://raw.githubusercontent.com/exceljs/exceljs/master/package.json, retrieved 2026-12-25. `"license": "MIT"`, `"version": "4.4.0"`. Description: "Read and Write xlsx and csv Files."
- Official README: https://github.com/exceljs/exceljs, retrieved 2026-12-25. Documents `workbook.xlsx.load(data)`, cached formula `result`, and `workbook.properties.date1904`.
- Latest tagged release: https://github.com/exceljs/exceljs/releases, retrieved 2026-12-25. `v4.4.0` released 2023-10-19.

MIT is compatible with `AGPL-3.0-or-later`. The API may add this package at Task 5 after the domain checkpoint. Domain stays free of the library.

## What ExcelJS documents

- XLSX read from a buffer: `await workbook.xlsx.load(data)`.
- Formula cells store `{ formula, result }`. ExcelJS does not calculate formulas. A missing cached `result` fails closed.
- Workbook epoch: `workbook.properties.date1904`.
- Encrypted workbook read is not documented. An unloadable, password-protected, or encrypted workbook fails closed.
- Macro execution is not documented. A macro-bearing workbook that cannot be read as ordinary XLSX fails closed.
- Legacy XLS/BIFF read is not documented. XLS import stays unsupported unless a later verified library adds it. Spec success criterion 3 already limits XLS to formats the verified library supports.

## Considered and not chosen

SheetJS Community Edition `xlsx` is Apache-2.0 and documents XLS and XLSX read.

Sources:

- Licence: https://docs.sheetjs.com/docs/miscellany/license/, retrieved 2026-12-25. Apache-2.0.
- Formats: https://docs.sheetjs.com/docs/miscellany/formats/, retrieved 2026-12-25. Reads XLS BIFF and XLSX.
- Node install: https://docs.sheetjs.com/docs/getting-started/installation/nodejs/, retrieved 2026-12-25. Current documented version is `0.20.3` from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. The public npm `xlsx` package remains `0.18.5`.
- Formula cache: https://docs.sheetjs.com/docs/csf/features/formulae/, retrieved 2026-12-25. Cached value is `cell.v`; a formula with no value is not calculated.
- Dates: https://docs.sheetjs.com/docs/csf/features/dates/, retrieved 2026-12-25. Excel 1900 and 1904 epochs.
- Encrypted XLSX: https://docs.sheetjs.com/docs/api/parse-options/, retrieved 2026-12-25. Community Edition throws on unsupported XLSX encryption; AES-CBC is documented as Pro.

SheetJS was not chosen because the current release is installed from a CDN tarball rather than the public npm registry this repository already uses, and because XLSX is the required V1 spreadsheet format.

## Date serials

- Microsoft: https://learn.microsoft.com/en-us/office/troubleshoot/excel/wrongly-assumes-1900-is-leap-year, retrieved 2026-12-25. Excel treats 1900 as a leap year for Lotus compatibility.
- SheetJS dates: https://docs.sheetjs.com/docs/csf/features/dates/, retrieved 2026-12-25. Default 1900 epoch; optional 1904 epoch. Documented example: `19-Feb-17` is serial `42785`.
- ECMA-376: https://www.ecma-international.org/publications-and-standards/standards/ecma-376/, retrieved 2026-12-25. Office Open XML includes the workbook date system.

Domain conversion uses those epochs. Serial `60` in the 1900 system is the fictitious 1900-02-29 and fails closed. Time fractions use the integer day only.

## Maintenance caveat

ExcelJS `4.4.0` is the latest tagged release and is more than three years old. That is recorded here. The package remains the npm-installable MIT reader for XLSX. If a later check finds it unusable on Node 22, this module stops rather than switching to an unverified parser.
