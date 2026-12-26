import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { HouseholdPanel, type WorkspaceSummary } from './household-panel';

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

const personal: WorkspaceSummary = {
  id: 'personal-user-1',
  kind: 'personal',
  name: 'Personal',
  role: 'owner',
  revision: 1,
};

const household: WorkspaceSummary = {
  id: 'household-1',
  kind: 'household',
  name: 'Home books',
  role: 'owner',
  revision: 1,
};

test('personal workspace stays private and empty households stay empty', async () => {
  const onSelectWorkspace = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/workspaces') {
        return jsonResponse({ workspaces: [personal] });
      }
      return jsonResponse({}, false);
    }),
  );

  render(
    <HouseholdPanel
      selectedWorkspaceId={null}
      onSelectWorkspace={onSelectWorkspace}
    />,
  );

  expect(
    await screen.findByRole('heading', { name: 'Household' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/personal books stay private/i)).toBeInTheDocument();
  expect(screen.queryByText(/sample household/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/LKR\s*\d/i)).not.toBeInTheDocument();
});

test('creates an empty household and lists it in the workspace switcher', async () => {
  const user = userEvent.setup();
  const onSelectWorkspace = vi.fn();
  let workspaces: WorkspaceSummary[] = [personal];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/workspaces') {
        return jsonResponse({ workspaces });
      }
      if (url === '/api/households' && init?.method === 'POST') {
        workspaces = [personal, household];
        return jsonResponse(household);
      }
      if (url === '/api/households/household-1') {
        return jsonResponse({
          id: household.id,
          name: household.name,
          revision: 1,
          role: 'owner',
          members: [
            {
              userId: 'user-1',
              role: 'owner',
              email: 'owner@example.com',
              name: 'Owner',
              revision: 1,
            },
          ],
          invitations: [],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      return jsonResponse({}, false);
    }),
  );

  const { rerender } = render(
    <HouseholdPanel
      selectedWorkspaceId={personal.id}
      onSelectWorkspace={onSelectWorkspace}
    />,
  );

  expect(
    await screen.findByRole('combobox', { name: 'Workspace' }),
  ).toBeInTheDocument();
  await user.type(screen.getByLabelText('Household name'), 'Home books');
  await user.click(screen.getByRole('button', { name: 'Create household' }));

  expect(onSelectWorkspace).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'household-1', kind: 'household' }),
  );

  rerender(
    <HouseholdPanel
      selectedWorkspaceId={household.id}
      onSelectWorkspace={onSelectWorkspace}
    />,
  );

  expect(
    await screen.findByText(/no household books yet/i),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('option', { name: /Home books/ }),
  ).toBeInTheDocument();
});

test('invite UI copies a token once and does not claim email delivery', async () => {
  const user = userEvent.setup();
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/workspaces') {
        return jsonResponse({ workspaces: [personal, household] });
      }
      if (url === '/api/households/household-1') {
        return jsonResponse({
          id: household.id,
          name: household.name,
          revision: 1,
          role: 'owner',
          members: [
            {
              userId: 'user-1',
              role: 'owner',
              email: 'owner@example.com',
              name: 'Owner',
              revision: 1,
            },
          ],
          invitations: [],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({ transactions: [] });
      }
      if (
        url === '/api/households/household-1/invitations' &&
        init?.method === 'POST'
      ) {
        return jsonResponse({
          token: 'invite-token-once',
          mailDelivered: false,
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(
    <HouseholdPanel
      selectedWorkspaceId={household.id}
      onSelectWorkspace={vi.fn()}
    />,
  );

  expect(
    await screen.findByText('owner', { selector: 'span' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/your role:/i)).toBeInTheDocument();
  await user.type(screen.getByLabelText('Invitee email'), 'member@example.com');
  await user.click(screen.getByRole('button', { name: 'Create invitation' }));

  expect(await screen.findByText('invite-token-once')).toBeInTheDocument();
  expect(
    screen.getAllByText(/monvra does not send invite email/i).length,
  ).toBeGreaterThan(0);
  expect(
    screen.queryByText(/invite email (was )?sent/i),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/delivered/i)).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Copy token' }));
  expect(writeText).toHaveBeenCalledWith('invite-token-once');
});

test('a viewer can read comments and cannot add one', async () => {
  const viewerHousehold: WorkspaceSummary = { ...household, role: 'viewer' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/workspaces') {
        return jsonResponse({ workspaces: [personal, viewerHousehold] });
      }
      if (url === '/api/households/household-1') {
        return jsonResponse({
          id: household.id,
          name: household.name,
          revision: 1,
          role: 'viewer',
          members: [
            {
              userId: 'user-1',
              role: 'owner',
              email: 'owner@example.com',
              name: 'Owner',
              revision: 1,
            },
            {
              userId: 'user-2',
              role: 'viewer',
              email: 'viewer@example.com',
              name: 'Viewer',
              revision: 1,
            },
          ],
          invitations: [],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [
            {
              id: 'txn-1',
              payee: 'Market',
            },
          ],
        });
      }
      if (url === '/api/ledger/transactions/txn-1/comments') {
        return jsonResponse({
          comments: [
            {
              id: 'comment-1',
              body: 'Split the market run',
              authorUserId: 'user-1',
            },
          ],
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(
    <HouseholdPanel
      selectedWorkspaceId={household.id}
      onSelectWorkspace={vi.fn()}
    />,
  );

  expect(
    await screen.findByText('viewer', { selector: 'span' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/your role:/i)).toBeInTheDocument();
  expect(screen.getByText('Split the market run')).toBeInTheDocument();
  expect(
    screen.getByText(/a viewer can read household books/i),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create invitation' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Add comment' }),
  ).not.toBeInTheDocument();
});

test('an editor can add a comment and sees the editor role label', async () => {
  const user = userEvent.setup();
  const editorHousehold: WorkspaceSummary = { ...household, role: 'editor' };
  const comments: Array<{ id: string; body: string; authorUserId: string }> =
    [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/workspaces') {
        return jsonResponse({ workspaces: [personal, editorHousehold] });
      }
      if (url === '/api/households/household-1') {
        return jsonResponse({
          id: household.id,
          name: household.name,
          revision: 1,
          role: 'editor',
          members: [
            {
              userId: 'user-2',
              role: 'editor',
              email: 'editor@example.com',
              name: 'Editor',
              revision: 1,
            },
          ],
          invitations: [],
        });
      }
      if (url === '/api/ledger/transactions') {
        return jsonResponse({
          transactions: [{ id: 'txn-1', payee: 'Market' }],
        });
      }
      if (
        url === '/api/ledger/transactions/txn-1/comments' &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse({ comments });
      }
      if (
        url === '/api/ledger/transactions/txn-1/comments' &&
        init?.method === 'POST'
      ) {
        comments.push({
          id: 'comment-1',
          body: 'Paid from household cash',
          authorUserId: 'user-2',
        });
        return jsonResponse({
          id: 'comment-1',
          body: 'Paid from household cash',
        });
      }
      return jsonResponse({}, false);
    }),
  );

  render(
    <HouseholdPanel
      selectedWorkspaceId={household.id}
      onSelectWorkspace={vi.fn()}
    />,
  );

  expect(
    await screen.findByText('editor', { selector: 'span' }),
  ).toBeInTheDocument();
  expect(screen.getByText(/your role:/i)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create invitation' }),
  ).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Comment'), 'Paid from household cash');
  await user.click(screen.getByRole('button', { name: 'Add comment' }));
  expect(
    await screen.findByText('Paid from household cash'),
  ).toBeInTheDocument();
});

test('switching back to personal ignores a late household load', async () => {
  let resolveHousehold: ((value: unknown) => void) | undefined;
  let householdReturned = false;
  const householdReady = new Promise((resolve) => {
    resolveHousehold = resolve;
  });
  const fetchMock = vi.fn(async (input: RequestInfo) => {
    const url = String(input);
    if (url === '/api/workspaces') {
      return jsonResponse({ workspaces: [personal, household] });
    }
    if (url === '/api/households/household-1') {
      await householdReady;
      householdReturned = true;
      return jsonResponse({
        id: household.id,
        name: household.name,
        revision: 1,
        role: 'owner',
        members: [
          {
            userId: 'user-1',
            role: 'owner',
            email: 'owner@example.com',
            name: 'Owner',
            revision: 1,
          },
        ],
        invitations: [],
      });
    }
    if (url === '/api/ledger/transactions') {
      return jsonResponse({ transactions: [] });
    }
    return jsonResponse({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);

  const { rerender } = render(
    <HouseholdPanel
      selectedWorkspaceId={household.id}
      onSelectWorkspace={vi.fn()}
    />,
  );

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/households/household-1',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  rerender(
    <HouseholdPanel
      selectedWorkspaceId={personal.id}
      onSelectWorkspace={vi.fn()}
    />,
  );

  expect(
    await screen.findByRole('heading', { name: 'Personal workspace' }),
  ).toBeInTheDocument();

  resolveHousehold?.(undefined);

  await waitFor(() => {
    expect(householdReturned).toBe(true);
  });
  expect(
    screen.getByRole('heading', { name: 'Personal workspace' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create invitation' }),
  ).not.toBeInTheDocument();
});

test('private pilot explains that household invitations are unavailable', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/access-policy') {
        return jsonResponse({
          privatePilot: true,
          registrationAvailable: false,
        });
      }
      if (url === '/api/workspaces') {
        return jsonResponse({ workspaces: [personal, household] });
      }
      if (url === '/api/households/household-1') {
        return jsonResponse({
          ...household,
          members: [],
          invitations: [],
        });
      }
      return jsonResponse({}, false);
    }),
  );
  render(
    <HouseholdPanel
      selectedWorkspaceId={household.id}
      onSelectWorkspace={vi.fn()}
    />,
  );
  expect(
    await screen.findByText(
      /Invitations are unavailable in this private pilot/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Accept invitation' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create invitation' }),
  ).not.toBeInTheDocument();
});
