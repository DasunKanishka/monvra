import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { formatMinor } from '../ledger/money';

type LedgerAccount = {
  id: string;
  name: string;
  kind: 'bank' | 'cash' | 'credit_card';
  currency: string;
  balanceMinor: number;
};

type ImportLine = {
  id: string;
  description: string;
  postedOn: string;
  amountMinor: number;
  currency: string;
  skipped: boolean;
  duplicate: boolean;
  categoryId?: string | null;
  merchantId?: string | null;
  suggestedMerchantId?: string | null;
  suggestedCategoryId?: string | null;
};

type ImportBatch = {
  id: string;
  status: string;
  warnings: string[];
  lines: ImportLine[];
};

const PARSERS = [
  { value: 'csv', label: 'CSV' },
  { value: 'ofx', label: 'OFX' },
  { value: 'qfx', label: 'QFX' },
  { value: 'qif', label: 'QIF' },
  { value: 'camt053', label: 'CAMT.053' },
  { value: 'mt940', label: 'MT940' },
  { value: 'xls', label: 'XLS' },
  { value: 'xlsx', label: 'XLSX' },
] as const;

type SpreadsheetSheet = {
  name: string;
  headers: string[];
};

function isSpreadsheetParser(
  parser: (typeof PARSERS)[number]['value'],
): parser is 'xls' | 'xlsx' {
  return parser === 'xls' || parser === 'xlsx';
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

function csvHeaders(contents: string): string[] {
  const header = contents.split(/\r?\n/).find((line) => line.trim() !== '');
  if (!header) {
    return [];
  }
  return header
    .split(',')
    .map((column) => column.trim())
    .filter((column) => column !== '');
}

export function ImportPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [accounts, setAccounts] = useState<LedgerAccount[] | null>(null);
  const [accountId, setAccountId] = useState('');
  const [parser, setParser] =
    useState<(typeof PARSERS)[number]['value']>('csv');
  const [contents, setContents] = useState('');
  const [contentsBase64, setContentsBase64] = useState('');
  const [sheets, setSheets] = useState<SpreadsheetSheet[]>([]);
  const [worksheet, setWorksheet] = useState('');
  const [dateColumn, setDateColumn] = useState('');
  const [amountColumn, setAmountColumn] = useState('');
  const [descriptionColumn, setDescriptionColumn] = useState('');
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [reversibleBatchId, setReversibleBatchId] = useState<string | null>(
    null,
  );
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [restoreContents, setRestoreContents] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const spreadsheet = isSpreadsheetParser(parser);
  const headers = useMemo(() => {
    if (spreadsheet) {
      return sheets.find((sheet) => sheet.name === worksheet)?.headers ?? [];
    }
    return csvHeaders(contents);
  }, [contents, sheets, spreadsheet, worksheet]);
  const selectedAccount = accounts?.find((account) => account.id === accountId);

  async function loadAccounts() {
    const response = await fetch('/api/ledger/accounts', {
      credentials: 'include',
    });
    if (!response.ok) {
      setError('Could not load accounts.');
      return;
    }
    const payload = (await response.json()) as { accounts: LedgerAccount[] };
    setAccounts(payload.accounts);
    if (!accountId && payload.accounts[0]) {
      setAccountId(payload.accounts[0].id);
    }
  }

  useEffect(() => {
    void loadAccounts();
    function refresh() {
      void loadAccounts();
    }
    window.addEventListener('monvra:ledger-changed', refresh);
    return () => window.removeEventListener('monvra:ledger-changed', refresh);
  }, []);

  useEffect(() => {
    if (headers.includes('Date')) {
      setDateColumn('Date');
    }
    if (headers.includes('Amount')) {
      setAmountColumn('Amount');
    }
    if (headers.includes('Description')) {
      setDescriptionColumn('Description');
    }
  }, [headers]);

  async function onPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const response = await fetch('/api/import/preview', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          spreadsheet
            ? {
                accountId,
                parser,
                contentsBase64,
                worksheet,
                mapping: {
                  date: dateColumn,
                  amount: amountColumn,
                  description: descriptionColumn,
                },
              }
            : {
                accountId,
                parser,
                contents,
                ...(parser === 'csv'
                  ? {
                      mapping: {
                        date: dateColumn,
                        amount: amountColumn,
                        description: descriptionColumn,
                      },
                    }
                  : {}),
              },
        ),
      });
      if (!response.ok) {
        setError(
          'Could not preview the statement. Check the file and mapping.',
        );
        return;
      }
      const payload = (await response.json()) as ImportBatch;
      setBatch(payload);
      setSkippedIds(
        payload.lines
          .filter((line) => line.skipped || line.duplicate)
          .map((line) => line.id),
      );
    } catch {
      setError('Could not preview the statement. Check the file and mapping.');
    } finally {
      setPending(false);
    }
  }

  async function keepSuggestion(
    lineId: string,
    body: { categoryId?: string; merchantId?: string },
  ) {
    if (!batch) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        `/api/import/lines/${lineId}/keep-suggestion`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        setError('Could not keep the suggestion.');
        return;
      }
      const refreshed = await fetch(`/api/import/batches/${batch.id}`, {
        credentials: 'include',
      });
      if (refreshed.ok) {
        setBatch((await refreshed.json()) as ImportBatch);
      }
    } catch {
      setError('Could not keep the suggestion.');
    } finally {
      setPending(false);
    }
  }

  async function onCommit() {
    if (!batch) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/import/batches/${batch.id}/commit`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ skipLineIds: skippedIds }),
      });
      if (!response.ok) {
        setError('Could not commit the import. No balances were changed.');
        return;
      }
      const committed = (await response.json()) as ImportBatch;
      setBatch(committed);
      if (committed.lines.some((line) => !line.skipped && !line.duplicate)) {
        setReversibleBatchId(committed.id);
      }
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await loadAccounts();
    } catch {
      setError('Could not commit the import. No balances were changed.');
    } finally {
      setPending(false);
    }
  }

  async function onDiscard() {
    if (!batch) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/import/batches/${batch.id}/discard`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        setError('Could not discard the preview.');
        return;
      }
      setBatch((await response.json()) as ImportBatch);
    } catch {
      setError('Could not discard the preview.');
    } finally {
      setPending(false);
    }
  }

  async function onRestore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const response = await fetch('/api/import/restore', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: restoreContents,
      });
      if (!response.ok) {
        setError(
          'Could not restore books. Restore works only in an empty workspace.',
        );
        return;
      }
      setRestoreContents('');
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await loadAccounts();
    } catch {
      setError(
        'Could not restore books. Restore works only in an empty workspace.',
      );
    } finally {
      setPending(false);
    }
  }

  async function download(format: 'csv' | 'json') {
    setError(null);
    try {
      const response = await fetch(`/api/export/transactions.${format}`, {
        credentials: 'include',
      });
      if (!response.ok) {
        setError('Could not download posted transactions.');
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `monvra-transactions.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not download posted transactions.');
    }
  }

  async function onReverse() {
    const batchId = reversibleBatchId ?? batch?.id;
    if (!batchId) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/import/batches/${batchId}/reverse`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        setError('Could not reverse the import batch.');
        return;
      }
      setBatch((await response.json()) as ImportBatch);
      setReversibleBatchId(null);
      window.dispatchEvent(new Event('monvra:ledger-changed'));
      await loadAccounts();
    } catch {
      setError('Could not reverse the import batch.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      id="imports"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Imports</h2>
      <p className="mt-2 max-w-xl text-muted">
        Preview a statement, skip lines you do not want, then commit a
        reversible batch. Preview does not change balances.
      </p>
      {accounts && accounts.length === 0 ? (
        <p className="mt-4 text-muted">
          No accounts yet. Create an account first.
        </p>
      ) : null}
      {error ? (
        <p className="mt-4 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}
      {accounts && accounts.length > 0 && !readOnly ? (
        <form className="mt-6 grid max-w-xl gap-4" onSubmit={onPreview}>
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="import-account"
          >
            Import account
            <select
              id="import-account"
              className={selectClass}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.currency}
                </option>
              ))}
            </select>
          </label>
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="import-parser"
          >
            Statement format
            <select
              id="import-parser"
              className={selectClass}
              value={parser}
              onChange={(event) => {
                setParser(
                  event.target.value as (typeof PARSERS)[number]['value'],
                );
                setContents('');
                setContentsBase64('');
                setSheets([]);
                setWorksheet('');
                setDateColumn('');
                setAmountColumn('');
                setDescriptionColumn('');
              }}
            >
              {PARSERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="import-file"
          >
            Statement file
            <input
              id="import-file"
              type="file"
              className="text-sm text-ink"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) {
                  return;
                }
                if (!spreadsheet) {
                  void file.text().then(setContents);
                  return;
                }
                setError(null);
                void (async () => {
                  try {
                    const encoded = await fileToBase64(file);
                    setContentsBase64(encoded);
                    const response = await fetch('/api/import/spreadsheet', {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({
                        parser,
                        contentsBase64: encoded,
                      }),
                    });
                    if (!response.ok) {
                      setSheets([]);
                      setWorksheet('');
                      setError(
                        'Could not read the workbook. Check the file and format.',
                      );
                      return;
                    }
                    const payload = (await response.json()) as {
                      sheets: SpreadsheetSheet[];
                    };
                    setSheets(payload.sheets);
                    const preferred =
                      payload.sheets.find(
                        (sheet) => sheet.headers.length > 0,
                      ) ?? payload.sheets[0];
                    setWorksheet(preferred?.name ?? '');
                  } catch {
                    setError(
                      'Could not read the workbook. Check the file and format.',
                    );
                  }
                })();
              }}
            />
          </label>
          {spreadsheet ? (
            <label
              className="flex flex-col gap-2 text-sm text-ink"
              htmlFor="import-worksheet"
            >
              Worksheet
              <select
                id="import-worksheet"
                className={selectClass}
                value={worksheet}
                onChange={(event) => setWorksheet(event.target.value)}
              >
                <option value="">Choose a worksheet</option>
                {sheets.map((sheet) => (
                  <option key={sheet.name} value={sheet.name}>
                    {sheet.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label
              className="flex flex-col gap-2 text-sm text-ink"
              htmlFor="import-contents"
            >
              Statement contents
              <textarea
                id="import-contents"
                className="min-h-32 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-ink"
                value={contents}
                onChange={(event) => setContents(event.target.value)}
              />
            </label>
          )}
          {parser === 'csv' || spreadsheet ? (
            <>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="import-date-column"
              >
                Date column
                <select
                  id="import-date-column"
                  className={selectClass}
                  value={dateColumn}
                  onChange={(event) => setDateColumn(event.target.value)}
                >
                  <option value="">Choose a column</option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="import-amount-column"
              >
                Amount column
                <select
                  id="import-amount-column"
                  className={selectClass}
                  value={amountColumn}
                  onChange={(event) => setAmountColumn(event.target.value)}
                >
                  <option value="">Choose a column</option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="import-description-column"
              >
                Description column
                <select
                  id="import-description-column"
                  className={selectClass}
                  value={descriptionColumn}
                  onChange={(event) => setDescriptionColumn(event.target.value)}
                >
                  <option value="">Choose a column</option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          <Button
            type="submit"
            disabled={
              pending ||
              !accountId ||
              (spreadsheet ? !contentsBase64 || !worksheet : !contents)
            }
          >
            Preview statement
          </Button>
        </form>
      ) : null}
      {batch ? (
        <div className="mt-6">
          {batch.warnings.length > 0 ? (
            <ul className="mb-4 list-disc pl-5 text-sm text-muted">
              {batch.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="py-2 font-medium">Skip</th>
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Description</th>
                <th className="py-2 font-medium">Amount</th>
                <th className="py-2 font-medium">Suggestion</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {batch.lines.map((line) => {
                const skipped =
                  skippedIds.includes(line.id) ||
                  line.skipped ||
                  line.duplicate;
                return (
                  <tr key={line.id} className="border-b border-line">
                    <td className="py-2">
                      <input
                        type="checkbox"
                        aria-label={`Skip ${line.description}`}
                        checked={skipped}
                        disabled={line.duplicate || batch.status !== 'preview'}
                        onChange={(event) => {
                          setSkippedIds((current) =>
                            event.target.checked
                              ? [...current, line.id]
                              : current.filter((id) => id !== line.id),
                          );
                        }}
                      />
                    </td>
                    <td className="py-2">{line.postedOn}</td>
                    <td className="py-2">{line.description}</td>
                    <td className="py-2">
                      {formatMinor(line.amountMinor, 2)} {line.currency}
                    </td>
                    <td className="py-2">
                      {batch.status === 'preview' &&
                      !skipped &&
                      (line.suggestedCategoryId || line.suggestedMerchantId) ? (
                        <div className="flex flex-col gap-2">
                          {line.suggestedCategoryId && !line.categoryId ? (
                            <Button
                              variant="outline"
                              disabled={pending}
                              onClick={() =>
                                void keepSuggestion(line.id, {
                                  categoryId: line.suggestedCategoryId!,
                                })
                              }
                            >
                              Keep suggested category
                            </Button>
                          ) : null}
                          {line.suggestedMerchantId && !line.merchantId ? (
                            <Button
                              variant="outline"
                              disabled={pending}
                              onClick={() =>
                                void keepSuggestion(line.id, {
                                  merchantId: line.suggestedMerchantId!,
                                })
                              }
                            >
                              Keep suggested merchant
                            </Button>
                          ) : null}
                          {line.categoryId ? <span>Category kept</span> : null}
                          {line.merchantId ? <span>Merchant kept</span> : null}
                        </div>
                      ) : line.categoryId || line.merchantId ? (
                        'Kept'
                      ) : (
                        'None'
                      )}
                    </td>
                    <td className="py-2">
                      {line.duplicate
                        ? 'Duplicate'
                        : skipped
                          ? 'Skipped'
                          : batch.status}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {selectedAccount ? (
            <p className="mt-4 text-sm text-ink">
              {selectedAccount.name} · {selectedAccount.currency} ·{' '}
              {formatMinor(selectedAccount.balanceMinor, 2)}
            </p>
          ) : null}
          {batch.status === 'preview' && !readOnly ? (
            <Button
              className="mt-4"
              disabled={pending}
              onClick={() => void onCommit()}
            >
              Commit import
            </Button>
          ) : null}
          {batch.status === 'preview' && !readOnly ? (
            <Button
              className="mt-4"
              variant="outline"
              disabled={pending}
              onClick={() => void onDiscard()}
            >
              Discard preview
            </Button>
          ) : null}
          {reversibleBatchId && !readOnly ? (
            <Button
              className="mt-4"
              variant="outline"
              disabled={pending}
              onClick={() => void onReverse()}
            >
              Reverse import
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button variant="outline" onClick={() => void download('json')}>
          Download JSON
        </Button>
        <Button variant="outline" onClick={() => void download('csv')}>
          Download CSV
        </Button>
      </div>
      {accounts && accounts.length === 0 && !readOnly ? (
        <form className="mt-6 grid max-w-xl gap-4" onSubmit={onRestore}>
          <label
            className="flex flex-col gap-2 text-sm text-ink"
            htmlFor="import-restore"
          >
            Monvra books export
            <textarea
              id="import-restore"
              className="min-h-32 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-ink"
              value={restoreContents}
              onChange={(event) => setRestoreContents(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={pending || !restoreContents}>
            Restore books
          </Button>
        </form>
      ) : null}
    </section>
  );
}
