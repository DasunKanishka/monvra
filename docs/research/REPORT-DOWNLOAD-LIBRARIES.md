# Report download library check

Status: recorded for `report-downloads` Task 1  
Retrieved: 2026-12-26

## PDF library and fonts

PDFKit `0.21.0` supports embedded fonts, vector graphics, and multi-page documents. See https://github.com/foliojs/pdfkit. `@types/pdfkit` `0.17.7` (MIT) is a development dependency.

| Package | Licence |
| --- | --- |
| `@fontsource/inter@5.3.2` | OFL-1.1 |
| `@noble/ciphers@2.5.0` | MIT |
| `@noble/hashes@2.5.1` | MIT |
| `brotli@2.2.0` | MIT |
| `dfa@2.0.0` | MIT |
| `fflate@0.8.4` | MIT |
| `fontkit@3.1.1` | MIT |
| `linebreak@2.2.0` | MIT |
| `pdfkit@0.21.0` | MIT |
| `png-js@3.2.0` | MIT |
| `restructure@3.0.2` | MIT |
| `unicode-properties@2.0.2` | MIT |
| `unicode-trie@3.0.0` | MIT |

The approved Fontsource packages `@fontsource/noto-sans-sinhala` `6.0.0` and `@fontsource/noto-sans-tamil` `6.0.0` are OFL-1.1 and provide only WOFF2 files. PDFKit failed while embedding those files with `RangeError: Offset is outside the bounds of the DataView`. Those two packages were removed.

The same Noto Sans Sinhala and Noto Sans Tamil fonts work as official TrueType files. They are bundled in `apps/api/assets/fonts/` with their OFL-1.1 licence notices, so the API Docker image contains them. Inter remains an installed package and retains its licence there.

Sources, retrieved 2026-12-26, at revision `fd17544827d0f0b9bb0c4c062f157bc2b324eea2`:

- https://github.com/notofonts/notofonts.github.io/blob/fd17544827d0f0b9bb0c4c062f157bc2b324eea2/fonts/NotoSansSinhala/hinted/ttf/NotoSansSinhala-Regular.ttf — SHA-256 `9e32612d47004552f3125e78648a9e2e7899a216ccd3cefbb93a9b5f4c809feb`
- https://github.com/notofonts/notofonts.github.io/blob/fd17544827d0f0b9bb0c4c062f157bc2b324eea2/fonts/NotoSansTamil/hinted/ttf/NotoSansTamil-Regular.ttf — SHA-256 `3c0a186feb3c63c7f6d63e1511dcdc144e745ae09b98e217c83f3e317974f6f9`

A sample PDF generated on Node 22.14.0 rendered Latin, Sinhala, and Tamil text. Visual inspection confirmed the glyphs. macOS PDFKit can render pages and extract text for local visual checks. Automated tests can inspect uncompressed PDF content streams and Unicode maps using Node's built-in zlib.

## Existing XLSX library

ExcelJS `4.4.0` writes workbooks in memory with `workbook.xlsx.writeBuffer()`. Its installed dependency tree:

| Package | Licence |
| --- | --- |
| `@fast-csv/format@4.3.5` | MIT |
| `@fast-csv/parse@4.3.6` | MIT |
| `@types/node@14.18.63` | MIT |
| `archiver-utils@2.1.0` | MIT |
| `archiver-utils@3.0.4` | MIT |
| `archiver@5.3.2` | MIT |
| `array-buffer-byte-length@1.0.2` | MIT |
| `arraybuffer.prototype.slice@1.0.4` | MIT |
| `async-function@1.0.0` | MIT |
| `async@3.2.6` | MIT |
| `available-typed-arrays@1.0.7` | MIT |
| `balanced-match@1.0.2` | MIT |
| `base64-js@1.5.1` | MIT |
| `big-integer@1.6.52` | Unlicense |
| `binary@0.3.0` | MIT |
| `bl@4.1.0` | MIT |
| `bluebird@3.4.7` | MIT |
| `brace-expansion@1.1.22` | MIT |
| `brace-expansion@2.1.8` | MIT |
| `buffer-crc32@0.2.13` | MIT |
| `buffer-indexof-polyfill@1.0.2` | MIT |
| `buffer@5.7.1` | MIT |
| `buffers@0.1.1` | UNKNOWN |
| `call-bind-apply-helpers@1.0.2` | MIT |
| `call-bind@1.0.9` | MIT |
| `call-bound@1.0.4` | MIT |
| `chainsaw@0.1.0` | MIT/X11 |
| `compress-commons@4.1.2` | MIT |
| `concat-map@0.0.1` | MIT |
| `core-util-is@1.0.3` | MIT |
| `crc-32@1.2.2` | Apache-2.0 |
| `crc32-stream@4.0.3` | MIT |
| `data-view-buffer@1.0.2` | MIT |
| `data-view-byte-length@1.0.2` | MIT |
| `data-view-byte-offset@1.0.1` | MIT |
| `dayjs@1.11.23` | MIT |
| `define-data-property@1.1.4` | MIT |
| `define-properties@1.2.1` | MIT |
| `dunder-proto@1.0.1` | MIT |
| `duplexer2@0.1.4` | BSD-3-Clause |
| `end-of-stream@1.4.5` | MIT |
| `es-abstract-get@1.0.0` | MIT |
| `es-abstract@1.24.2` | MIT |
| `es-define-property@1.0.1` | MIT |
| `es-errors@1.3.0` | MIT |
| `es-object-atoms@1.1.2` | MIT |
| `es-set-tostringtag@2.1.0` | MIT |
| `es-to-primitive@1.3.4` | MIT |
| `exceljs@4.4.0` | MIT |
| `fast-csv@4.3.6` | MIT |
| `for-each@0.3.5` | MIT |
| `fs-constants@1.0.0` | MIT |
| `fs.realpath@1.0.0` | ISC |
| `fstream@1.0.12` | ISC |
| `function-bind@1.1.2` | MIT |
| `function.prototype.name@1.2.0` | MIT |
| `functions-have-names@1.2.3` | MIT |
| `generator-function@2.0.1` | MIT |
| `get-intrinsic@1.3.0` | MIT |
| `get-proto@1.0.1` | MIT |
| `get-symbol-description@1.1.0` | MIT |
| `glob@7.2.3` | ISC |
| `globalthis@1.0.4` | MIT |
| `gopd@1.2.0` | MIT |
| `graceful-fs@4.2.12` | BlueOak-1.0.0 |
| `has-bigints@1.1.0` | MIT |
| `has-property-descriptors@1.0.2` | MIT |
| `has-proto@1.2.0` | MIT |
| `has-symbols@1.1.0` | MIT |
| `has-tostringtag@1.0.2` | MIT |
| `hasown@2.0.4` | MIT |
| `ieee754@1.2.1` | BSD-3-Clause |
| `immediate@3.0.6` | MIT |
| `inflight@1.0.6` | ISC |
| `inherits@2.0.4` | ISC |
| `internal-slot@1.1.0` | MIT |
| `is-array-buffer@3.0.5` | MIT |
| `is-async-function@2.1.1` | MIT |
| `is-bigint@1.1.0` | MIT |
| `is-boolean-object@1.2.2` | MIT |
| `is-callable@1.2.7` | MIT |
| `is-data-view@1.0.3` | MIT |
| `is-date-object@1.1.0` | MIT |
| `is-document.all@1.0.0` | MIT |
| `is-finalizationregistry@1.1.1` | MIT |
| `is-generator-function@1.1.2` | MIT |
| `is-map@2.0.3` | MIT |
| `is-negative-zero@2.0.3` | MIT |
| `is-number-object@1.1.1` | MIT |
| `is-regex@1.2.1` | MIT |
| `is-set@2.0.3` | MIT |
| `is-shared-array-buffer@1.0.4` | MIT |
| `is-string@1.1.1` | MIT |
| `is-symbol@1.1.1` | MIT |
| `is-typed-array@1.1.15` | MIT |
| `is-weakmap@2.0.2` | MIT |
| `is-weakref@1.1.1` | MIT |
| `is-weakset@2.0.4` | MIT |
| `isarray@1.0.0` | MIT |
| `isarray@2.0.5` | MIT |
| `jszip@3.10.2` | (MIT OR GPL-3.0-or-later) |
| `lazystream@1.0.1` | MIT |
| `lie@3.3.0` | MIT |
| `listenercount@1.0.1` | ISC |
| `lodash.defaults@4.2.0` | MIT |
| `lodash.difference@4.5.0` | MIT |
| `lodash.escaperegexp@4.1.2` | MIT |
| `lodash.flatten@4.4.0` | MIT |
| `lodash.groupby@4.6.0` | MIT |
| `lodash.isboolean@3.0.3` | MIT |
| `lodash.isequal@4.5.0` | MIT |
| `lodash.isfunction@3.0.9` | MIT |
| `lodash.isnil@4.0.0` | MIT |
| `lodash.isplainobject@4.0.6` | MIT |
| `lodash.isundefined@3.0.1` | MIT |
| `lodash.union@4.6.0` | MIT |
| `lodash.uniq@4.5.0` | MIT |
| `math-intrinsics@1.1.0` | MIT |
| `minimatch@3.1.5` | ISC |
| `minimatch@5.1.9` | ISC |
| `minimist@1.2.8` | MIT |
| `mkdirp@0.5.6` | MIT |
| `normalize-path@3.0.0` | MIT |
| `object-inspect@1.14.0` | MIT |
| `object-keys@1.1.1` | MIT |
| `object.assign@4.1.7` | MIT |
| `once@1.4.0` | ISC |
| `own-keys@1.0.2` | MIT |
| `pako@1.0.11` | (MIT AND Zlib) |
| `path-is-absolute@1.0.1` | MIT |
| `possible-typed-array-names@1.1.0` | MIT |
| `process-nextick-args@2.0.1` | MIT |
| `readable-stream@2.3.8` | MIT |
| `readable-stream@3.6.2` | MIT |
| `readdir-glob@1.1.3` | Apache-2.0 |
| `reflect.getprototypeof@1.0.10` | MIT |
| `regexp.prototype.flags@1.5.4` | MIT |
| `rimraf@2.7.1` | ISC |
| `safe-array-concat@1.1.4` | MIT |
| `safe-buffer@5.1.2` | MIT |
| `safe-buffer@5.2.1` | MIT |
| `safe-push-apply@1.0.0` | MIT |
| `safe-regex-test@1.1.0` | MIT |
| `saxes@5.0.1` | ISC |
| `set-function-length@1.2.2` | MIT |
| `set-function-name@2.0.2` | MIT |
| `set-proto@1.0.0` | MIT |
| `setimmediate@1.0.5` | MIT |
| `side-channel-list@1.0.1` | MIT |
| `side-channel-map@1.0.1` | MIT |
| `side-channel-weakmap@1.0.2` | MIT |
| `side-channel@1.1.1` | MIT |
| `stop-iteration-iterator@1.1.0` | MIT |
| `string.prototype.trim@1.2.11` | MIT |
| `string.prototype.trimend@1.0.10` | MIT |
| `string.prototype.trimstart@1.0.8` | MIT |
| `string_decoder@1.1.1` | MIT |
| `string_decoder@1.4.0` | MIT |
| `tar-stream@2.2.0` | MIT |
| `tmp@0.2.7` | MIT |
| `traverse@0.3.10` | MIT |
| `typed-array-buffer@1.0.3` | MIT |
| `typed-array-byte-length@1.0.3` | MIT |
| `typed-array-byte-offset@1.0.5` | MIT |
| `typed-array-length@1.0.8` | MIT |
| `typedarray.prototype.slice@1.0.6` | MIT |
| `unbox-primitive@1.1.0` | MIT |
| `unzipper@0.10.14` | MIT |
| `util-deprecate@1.0.2` | MIT |
| `uuid@8.3.2` | MIT |
| `which-boxed-primitive@1.1.1` | MIT |
| `which-builtin-type@1.2.1` | MIT |
| `which-collection@1.0.2` | MIT |
| `which-typed-array@1.1.24` | MIT |
| `wrappy@1.0.2` | ISC |
| `xmlchars@2.2.0` | MIT |
| `zip-stream@4.1.1` | MIT |

`buffers` `0.1.1` is a pre-existing ExcelJS dependency through `unzipper` and `binary`. Its installed package and npm metadata do not declare a licence. It belongs to the streaming workbook reader, which the new download path does not use. This remains a licensing follow-up for hardening.

## Security audit

`pnpm audit --prod` reported the same two findings before and after adding the PDF dependencies:

- High: `unzipper` `0.10.14`, GHSA-2756-j7rr-9464, path traversal when extracting archives to disk. ExcelJS uses `unzipper` in its streaming workbook reader. Report downloads write a new workbook in memory and extract no archives.
- Moderate: `uuid` `8.3.2`, GHSA-w5hq-g745-h8pq, missing bounds checks in UUID v3, v5, and v6 when a caller supplies an output buffer. ExcelJS uses UUID v4.

Neither finding is reached by generating report downloads. Both remain recorded for hardening.
