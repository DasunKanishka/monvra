const WORKSPACE_HEADER = 'x-monvra-workspace';

const SCOPED_PREFIXES = [
  '/api/ledger',
  '/api/import',
  '/api/export',
  '/api/budget',
  '/api/planning',
  '/api/investments',
  '/api/business',
  '/api/intelligence',
  '/api/reports',
];

let selectedWorkspaceId: string | null = null;

export function setSelectedWorkspaceId(workspaceId: string | null): void {
  selectedWorkspaceId = workspaceId;
}

export function getSelectedWorkspaceId(): string | null {
  return selectedWorkspaceId;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.pathname;
  }
  return input.url;
}

function isWorkspaceScoped(url: string): boolean {
  const path = url.startsWith('http') ? new URL(url).pathname : url;
  return SCOPED_PREFIXES.some(
    (prefix) =>
      path === prefix ||
      path.startsWith(`${prefix}/`) ||
      path.startsWith(`${prefix}?`),
  );
}

export function installWorkspaceFetch(): () => void {
  const current = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = requestUrl(input);
    if (!selectedWorkspaceId || !isWorkspaceScoped(url)) {
      return current(input, init);
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (!headers.has(WORKSPACE_HEADER)) {
      headers.set(WORKSPACE_HEADER, selectedWorkspaceId);
    }
    return current(input, {
      ...init,
      headers,
      credentials: init?.credentials ?? 'include',
    });
  };
  return () => {
    window.fetch = current;
    selectedWorkspaceId = null;
  };
}
