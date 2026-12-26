import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { ImportPanel } from './import-panel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: async () => body,
  };
}

const cashAccount = {
  id: 'acct-1',
  name: 'Cash tin',
  kind: 'cash',
  currency: 'LKR',
  balanceMinor: 0,
};

test('empty books show the import surface without invented figures', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ImportPanel />);

  expect(
    await screen.findByRole('heading', { name: 'Imports' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/no accounts yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Migration source')).toBeInTheDocument();
  expect(screen.queryByText(/ynab/i)).not.toBeInTheDocument();
});

test('previews an Actual migration, shows the unsupported-field report, and commits', async () => {
  const user = userEvent.setup();
  let accounts: Array<typeof cashAccount> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({ accounts });
      }
      if (url === '/api/import/migration/preview' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          source: string;
          contentsBase64?: string;
        };
        expect(body.source).toBe('actual');
        expect(body.contentsBase64?.length).toBeGreaterThan(0);
        return jsonResponse({
          id: 'migration-1',
          status: 'preview',
          source: 'actual',
          accounts: [
            {
              sourceId: 'acct-cash',
              name: 'Cash tin',
              kind: 'cash',
              currency: 'LKR',
              archived: false,
            },
          ],
          transactions: [
            {
              sourceId: 'txn-1',
              postedOn: '2026-12-23',
              amountMinor: -2500,
              currency: 'LKR',
              description: 'Market',
              kind: 'expense',
            },
          ],
          report: [
            {
              sourceKind: 'rule',
              sourceId: 'rule-1',
              reason: 'unsupported',
              imported: false,
            },
          ],
        });
      }
      if (
        url === '/api/import/migration/migration-1/commit' &&
        init?.method === 'POST'
      ) {
        accounts = [{ ...cashAccount, balanceMinor: -2500 }];
        return jsonResponse({ id: 'migration-1', status: 'committed' });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ImportPanel />);

  expect(await screen.findByLabelText('Migration source')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Migration source'), 'actual');
  const file = new File(['zip-bytes'], 'actual.zip', {
    type: 'application/zip',
  });
  await user.upload(screen.getByLabelText('Actual export zip'), file);
  await user.click(screen.getByRole('button', { name: 'Preview migration' }));
  expect(await screen.findByText('Market')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Unsupported-field report' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/rule rule-1: unsupported/i)).toBeInTheDocument();
  expect(screen.queryByText(/Cash tin · LKR · -25.00/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Commit migration' }));
  expect(
    await screen.findByText(/Cash tin · LKR · -25.00/),
  ).toBeInTheDocument();
});

test('maps and previews a CSV, skips a line, commits, and shows the derived balance', async () => {
  const user = userEvent.setup();
  let balanceMinor = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [{ ...cashAccount, balanceMinor }],
        });
      }
      if (url === '/api/import/preview' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          mapping: { date: string; amount: string; description: string };
        };
        expect(body.mapping).toEqual({
          date: 'Date',
          amount: 'Amount',
          description: 'Description',
        });
        return jsonResponse({
          id: 'batch-1',
          status: 'preview',
          warnings: [],
          lines: [
            {
              id: 'line-1',
              description: 'Market',
              postedOn: '2026-12-23',
              amountMinor: -2500,
              currency: 'LKR',
              skipped: false,
              duplicate: false,
            },
            {
              id: 'line-2',
              description: 'Bus',
              postedOn: '2026-12-23',
              amountMinor: -1000,
              currency: 'LKR',
              skipped: false,
              duplicate: false,
            },
          ],
        });
      }
      if (
        url === '/api/import/batches/batch-1/commit' &&
        init?.method === 'POST'
      ) {
        const body = JSON.parse(String(init.body)) as { skipLineIds: string[] };
        expect(body.skipLineIds).toEqual(['line-2']);
        balanceMinor = -2500;
        return jsonResponse({
          id: 'batch-1',
          status: 'committed',
          warnings: [],
          lines: [
            {
              id: 'line-1',
              description: 'Market',
              postedOn: '2026-12-23',
              amountMinor: -2500,
              currency: 'LKR',
              skipped: false,
              duplicate: false,
            },
            {
              id: 'line-2',
              description: 'Bus',
              postedOn: '2026-12-23',
              amountMinor: -1000,
              currency: 'LKR',
              skipped: true,
              duplicate: false,
            },
          ],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ImportPanel />);

  expect(await screen.findByLabelText('Import account')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Import account'), 'acct-1');
  await user.selectOptions(screen.getByLabelText('Statement format'), 'csv');
  await user.type(
    screen.getByLabelText('Statement contents'),
    'Date,Amount,Description\n2026-12-23,-25.00,Market\n2026-12-23,-10.00,Bus\n',
  );
  await user.selectOptions(screen.getByLabelText('Date column'), 'Date');
  await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
  await user.selectOptions(
    screen.getByLabelText('Description column'),
    'Description',
  );
  await user.click(screen.getByRole('button', { name: 'Preview statement' }));

  expect(await screen.findByText('Market')).toBeInTheDocument();
  expect(screen.getByText('Bus')).toBeInTheDocument();
  await user.click(screen.getByLabelText('Skip Bus'));
  await user.click(screen.getByRole('button', { name: 'Commit import' }));

  expect(
    await screen.findByText(/Cash tin · LKR · -25.00/),
  ).toBeInTheDocument();
});

test('duplicate preview lines stay visible as skipped and do not change the balance', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/ledger/accounts') {
        return jsonResponse({
          accounts: [{ ...cashAccount, balanceMinor: -2500 }],
        });
      }
      if (url === '/api/import/preview' && init?.method === 'POST') {
        return jsonResponse({
          id: 'batch-2',
          status: 'preview',
          warnings: [],
          lines: [
            {
              id: 'line-dup',
              description: 'Market',
              postedOn: '2026-12-23',
              amountMinor: -2500,
              currency: 'LKR',
              skipped: false,
              duplicate: true,
            },
          ],
        });
      }
      if (
        url === '/api/import/batches/batch-2/commit' &&
        init?.method === 'POST'
      ) {
        return jsonResponse({
          id: 'batch-2',
          status: 'committed',
          warnings: [],
          lines: [
            {
              id: 'line-dup',
              description: 'Market',
              postedOn: '2026-12-23',
              amountMinor: -2500,
              currency: 'LKR',
              skipped: false,
              duplicate: true,
            },
          ],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(<ImportPanel />);

  await user.selectOptions(
    await screen.findByLabelText('Import account'),
    'acct-1',
  );
  await user.type(
    screen.getByLabelText('Statement contents'),
    'Date,Amount,Description\n2026-12-23,-25.00,Market\n',
  );
  await user.selectOptions(screen.getByLabelText('Date column'), 'Date');
  await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
  await user.selectOptions(
    screen.getByLabelText('Description column'),
    'Description',
  );
  await user.click(screen.getByRole('button', { name: 'Preview statement' }));

  expect(await screen.findByText(/duplicate/i)).toBeInTheDocument();
  expect(screen.getByLabelText('Skip Market')).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Commit import' }));
  expect(
    await screen.findByText(/Cash tin · LKR · -25.00/),
  ).toBeInTheDocument();
});

test('keeps reverse available for the posting batch after a duplicate re-import', async () => {
  const user = userEvent.setup();
  let balanceMinor = 0;
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/ledger/accounts') {
      return jsonResponse({
        accounts: [{ ...cashAccount, balanceMinor }],
      });
    }
    if (url === '/api/import/preview' && init?.method === 'POST') {
      const duplicate = balanceMinor === -2500;
      return jsonResponse({
        id: duplicate ? 'batch-2' : 'batch-1',
        status: 'preview',
        warnings: [],
        lines: [
          {
            id: duplicate ? 'line-dup' : 'line-1',
            description: 'Market',
            postedOn: '2026-12-23',
            amountMinor: -2500,
            currency: 'LKR',
            skipped: false,
            duplicate,
          },
        ],
      });
    }
    if (
      url === '/api/import/batches/batch-1/commit' &&
      init?.method === 'POST'
    ) {
      balanceMinor = -2500;
      return jsonResponse({
        id: 'batch-1',
        status: 'committed',
        warnings: [],
        lines: [
          {
            id: 'line-1',
            description: 'Market',
            postedOn: '2026-12-23',
            amountMinor: -2500,
            currency: 'LKR',
            skipped: false,
            duplicate: false,
          },
        ],
      });
    }
    if (
      url === '/api/import/batches/batch-2/commit' &&
      init?.method === 'POST'
    ) {
      return jsonResponse({
        id: 'batch-2',
        status: 'committed',
        warnings: [],
        lines: [
          {
            id: 'line-dup',
            description: 'Market',
            postedOn: '2026-12-23',
            amountMinor: -2500,
            currency: 'LKR',
            skipped: false,
            duplicate: true,
          },
        ],
      });
    }
    if (
      url === '/api/import/batches/batch-1/reverse' &&
      init?.method === 'POST'
    ) {
      balanceMinor = 0;
      return jsonResponse({
        id: 'batch-1',
        status: 'reversed',
        warnings: [],
        lines: [
          {
            id: 'line-1',
            description: 'Market',
            postedOn: '2026-12-23',
            amountMinor: -2500,
            currency: 'LKR',
            skipped: false,
            duplicate: false,
          },
        ],
      });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<ImportPanel />);

  await user.selectOptions(
    await screen.findByLabelText('Import account'),
    'acct-1',
  );
  await user.type(
    screen.getByLabelText('Statement contents'),
    'Date,Amount,Description\n2026-12-23,-25.00,Market\n',
  );
  await user.selectOptions(screen.getByLabelText('Date column'), 'Date');
  await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
  await user.selectOptions(
    screen.getByLabelText('Description column'),
    'Description',
  );
  await user.click(screen.getByRole('button', { name: 'Preview statement' }));
  await user.click(
    await screen.findByRole('button', { name: 'Commit import' }),
  );
  expect(
    await screen.findByText(/Cash tin · LKR · -25.00/),
  ).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Preview statement' }));
  expect(await screen.findByText(/duplicate/i)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Commit import' }));
  expect(screen.getByText(/Cash tin · LKR · -25.00/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Reverse import' }));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/import/batches/batch-1/reverse',
    expect.objectContaining({ method: 'POST' }),
  );
  expect(await screen.findByText(/Cash tin · LKR · 0.00/)).toBeInTheDocument();
});

test('downloads posted transactions as CSV and JSON', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo) => {
    const url = String(input);
    if (url === '/api/ledger/accounts') {
      return jsonResponse({ accounts: [cashAccount] });
    }
    if (url === '/api/export/transactions.json') {
      return {
        ok: true,
        blob: async () => new Blob(['{"transactions":[]}']),
        json: async () => ({ transactions: [] }),
      };
    }
    if (url === '/api/export/transactions.csv') {
      return {
        ok: true,
        blob: async () => new Blob(['id,date\n']),
        json: async () => ({}),
      };
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:export'),
    revokeObjectURL: vi.fn(),
  });

  render(<ImportPanel />);

  await screen.findByRole('heading', { name: 'Imports' });
  await user.click(screen.getByRole('button', { name: 'Download JSON' }));
  await user.click(screen.getByRole('button', { name: 'Download CSV' }));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/export/transactions.json',
    expect.objectContaining({ credentials: 'include' }),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/export/transactions.csv',
    expect.objectContaining({ credentials: 'include' }),
  );
});

test('offers XLSX, inspects a workbook, maps columns, and keeps PDF unclaimed', async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/ledger/accounts') {
      return jsonResponse({ accounts: [cashAccount] });
    }
    if (url === '/api/import/spreadsheet' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as {
        parser: string;
        contentsBase64: string;
      };
      expect(body.parser).toBe('xlsx');
      expect(body.contentsBase64.length).toBeGreaterThan(0);
      return jsonResponse({
        sheets: [
          { name: 'Notes', headers: [] },
          { name: 'Statement', headers: ['Date', 'Amount', 'Description'] },
        ],
      });
    }
    if (url === '/api/import/preview' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as {
        parser: string;
        worksheet: string;
        mapping: { date: string; amount: string; description: string };
        contents?: string;
        contentsBase64?: string;
      };
      expect(body.parser).toBe('xlsx');
      expect(body.worksheet).toBe('Statement');
      expect(body.contents).toBeUndefined();
      expect(body.contentsBase64?.length).toBeGreaterThan(0);
      expect(body.mapping).toEqual({
        date: 'Date',
        amount: 'Amount',
        description: 'Description',
      });
      return jsonResponse({
        id: 'batch-xlsx',
        status: 'preview',
        warnings: [],
        lines: [
          {
            id: 'line-xlsx',
            description: 'Market',
            postedOn: '2026-12-23',
            amountMinor: -2500,
            currency: 'LKR',
            skipped: false,
            duplicate: false,
          },
        ],
      });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<ImportPanel />);

  expect(await screen.findByLabelText('Import account')).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'XLS' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'XLSX' })).toBeInTheDocument();
  expect(
    screen.queryByRole('option', { name: /pdf/i }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/pdf import/i)).not.toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Import account'), 'acct-1');
  await user.selectOptions(screen.getByLabelText('Statement format'), 'xlsx');
  const file = new File(['xlsx-bytes'], 'statement.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  await user.upload(screen.getByLabelText('Statement file'), file);
  await user.selectOptions(
    await screen.findByLabelText('Worksheet'),
    'Statement',
  );
  await user.selectOptions(screen.getByLabelText('Date column'), 'Date');
  await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
  await user.selectOptions(
    screen.getByLabelText('Description column'),
    'Description',
  );
  await user.click(screen.getByRole('button', { name: 'Preview statement' }));
  expect(await screen.findByText('Market')).toBeInTheDocument();
});
