import { mockReportDashboard } from '../../test/report-dashboard';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  installWorkspaceFetch,
  setSelectedWorkspaceId,
} from '../../lib/workspace';
import { ReportsPanel } from './reports-panel';

const overview = {
  currency: 'LKR',
  fromOn: '2026-12-01',
  toOn: '2026-12-31',
  accountId: null,
  categoryId: null,
  tagId: null,
  incomeMinor: 0,
  expenseMinor: 0,
  netMinor: 0,
  categories: [],
  uncategorisedMinor: 0,
  heatmap: [],
  comparison: {
    currentMinor: 0,
    previousMinor: 0,
    deltaMinor: 0,
    previousFromOn: '2026-10-31',
    previousToOn: '2026-11-30',
  },
  unconverted: [],
  empty: true,
};

let requests: Array<{ url: string; workspace: string | null }>;
let downloadHandler: (url: string) => Promise<Response>;
let overviewHandler: (url: string) => Promise<Response>;
let restoreFetch: () => void;
let saved: string[];
let createUrl: ReturnType<typeof vi.fn>;
let revokeUrl: ReturnType<typeof vi.fn>;

const types: Record<string, string> = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function fileResponse(url: string): Response {
  const format = new URL(url, 'http://localhost').pathname.split('.').pop()!;
  return new Response('report', {
    headers: {
      'content-type': types[format]!,
      ...(format === 'json'
        ? {}
        : {
            'content-disposition': `attachment; filename="monvra-report.${format}"`,
          }),
    },
  });
}

beforeEach(() => {
  requests = [];
  saved = [];
  downloadHandler = async (url) => fileResponse(url);
  overviewHandler = async (url) => {
    const params = new URL(url, 'http://localhost').searchParams;
    return Response.json({
      ...overview,
      fromOn: params.get('fromOn') ?? overview.fromOn,
      toOn: params.get('toOn') ?? overview.toOn,
      accountId: params.get('accountId'),
      categoryId: params.get('categoryId'),
      tagId: params.get('tagId'),
    });
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({
        url,
        workspace: new Headers(init?.headers).get('x-monvra-workspace'),
      });
      if (url.startsWith('/api/reports/dashboard'))
        return mockReportDashboard(url);
      if (url.startsWith('/api/reports/overview')) return overviewHandler(url);
      if (url.startsWith('/api/reports/download.')) return downloadHandler(url);
      if (url === '/api/ledger/accounts') {
        return Response.json({ accounts: [{ id: 'cash', name: 'Cash' }] });
      }
      return new Response('{}', { status: 404 });
    }),
  );
  restoreFetch = installWorkspaceFetch();
  setSelectedWorkspaceId('household-1');
  createUrl = vi.fn(() => 'blob:report');
  revokeUrl = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createUrl,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeUrl,
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
});

afterEach(() => {
  cleanup();
  restoreFetch();
  setSelectedWorkspaceId(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function button(format: string) {
  return screen.getByRole('button', { name: `Download ${format}` });
}

async function ready() {
  await screen.findByText('No posted report figures yet.');
  await waitFor(() => expect(button('PDF')).toBeEnabled());
}

test('all four downloads use the selected workspace and applied filters', async () => {
  const user = userEvent.setup();
  render(<ReportsPanel />);
  expect(button('PDF')).toBeDisabled();
  await ready();

  await user.selectOptions(screen.getByLabelText('Account'), 'cash');
  expect(
    screen.getByText(/downloads use the previously applied filters/i),
  ).toBeInTheDocument();

  for (const format of ['CSV', 'JSON', 'PDF', 'XLSX']) {
    await user.click(button(format));
  }
  await waitFor(() => expect(saved).toHaveLength(4));
  let downloads = requests.filter((r) => r.url.includes('/download.'));
  expect(downloads).toHaveLength(4);
  for (const request of downloads) {
    expect(request.workspace).toBe('household-1');
    expect(request.url).not.toContain('accountId');
  }

  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() =>
    expect(
      screen.queryByText(/downloads use the previously applied filters/i),
    ).not.toBeInTheDocument(),
  );
  await ready();
  button('PDF').focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(saved).toHaveLength(5));
  downloads = requests.filter((r) => r.url.includes('/download.'));
  expect(downloads[4]!.url).toContain('accountId=cash');
  await waitFor(() => expect(revokeUrl).toHaveBeenCalledTimes(5));
});

test('download errors save no file and allow retry', async () => {
  const user = userEvent.setup();
  render(<ReportsPanel />);
  await ready();
  downloadHandler = async () =>
    Response.json(
      { error: { message: 'Download the XLSX report instead.' } },
      { status: 422 },
    );
  await user.click(button('PDF'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Download the XLSX report instead.',
  );
  expect(saved).toHaveLength(0);

  downloadHandler = async () =>
    new Response('<html>Sign in</html>', {
      headers: { 'content-type': 'text/html' },
    });
  await user.click(button('PDF'));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not download the report.',
    ),
  );
  expect(saved).toHaveLength(0);

  downloadHandler = async (url) => fileResponse(url);
  await user.click(button('PDF'));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('failed report loads disable downloads until a successful reload', async () => {
  const user = userEvent.setup();
  render(<ReportsPanel />);
  await ready();
  const original = overviewHandler;
  overviewHandler = async () => new Response('{}', { status: 500 });
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load reports.',
  );
  for (const format of ['CSV', 'JSON', 'PDF', 'XLSX']) {
    expect(button(format)).toBeDisabled();
  }
  overviewHandler = original;
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  await ready();
});

test('switching workspaces discards an in-flight download', async () => {
  const user = userEvent.setup();
  const view = render(<ReportsPanel />);
  await ready();
  let resolve!: (response: Response) => void;
  downloadHandler = () =>
    new Promise<Response>((done) => {
      resolve = done;
    });
  await user.click(button('XLSX'));
  expect(screen.getByRole('status')).toHaveTextContent(/preparing/i);
  setSelectedWorkspaceId('household-2');
  view.unmount();
  await act(async () => {
    resolve(fileResponse('/api/reports/download.xlsx'));
  });
  expect(saved).toHaveLength(0);
  expect(createUrl).not.toHaveBeenCalled();
});

test('an older overview response does not replace a newer report', async () => {
  const user = userEvent.setup();
  render(<ReportsPanel />);
  await ready();

  let resolveOld!: (response: Response) => void;
  const original = overviewHandler;
  overviewHandler = () =>
    new Promise<Response>((done) => {
      resolveOld = done;
    });
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  expect(button('PDF')).toBeDisabled();

  overviewHandler = original;
  await user.selectOptions(screen.getByLabelText('Account'), 'cash');
  await user.click(screen.getByRole('button', { name: 'Apply filters' }));
  await ready();

  await act(async () => {
    resolveOld(Response.json(overview));
  });
  await user.click(button('CSV'));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(
    requests.filter((r) => r.url.includes('/download.')).at(-1)!.url,
  ).toContain('accountId=cash');
});
