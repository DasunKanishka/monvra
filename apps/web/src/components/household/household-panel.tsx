import { useEffect, useState, type FormEvent } from 'react';
import { useAccessPolicy } from '../auth/access-policy';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { Input } from '../ui/input';

export type WorkspaceSummary = {
  id: string;
  kind: 'personal' | 'household';
  name: string;
  role: 'owner' | 'administrator' | 'editor' | 'viewer';
  revision: number;
};

type Member = {
  userId: string;
  role: WorkspaceSummary['role'];
  email: string;
  name: string;
  revision: number;
};

type Invitation = {
  id: string;
  inviteeEmail: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  revision: number;
};

type HouseholdDetail = {
  id: string;
  name: string;
  revision: number;
  role: WorkspaceSummary['role'];
  members: Member[];
  invitations: Invitation[];
};

type ListedTransaction = {
  id: string;
  payee: string;
};

type Comment = {
  id: string;
  body: string;
  authorUserId: string;
};

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

function canWrite(role: WorkspaceSummary['role'] | undefined): boolean {
  return role === 'owner' || role === 'administrator' || role === 'editor';
}

function canManage(role: WorkspaceSummary['role'] | undefined): boolean {
  return role === 'owner' || role === 'administrator';
}

export function HouseholdPanel({
  selectedWorkspaceId,
  onSelectWorkspace,
  currentEmail,
}: {
  selectedWorkspaceId: string | null;
  onSelectWorkspace: (workspace: WorkspaceSummary) => void;
  currentEmail?: string;
}) {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[] | null>(null);
  const [detail, setDetail] = useState<HouseholdDetail | null>(null);
  const [transactions, setTransactions] = useState<ListedTransaction[]>([]);
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [householdName, setHouseholdName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<
    'administrator' | 'editor' | 'viewer'
  >('editor');
  const [acceptToken, setAcceptToken] = useState('');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const privatePilot = useAccessPolicy()?.privatePilot === true;

  const selected = workspaces?.find((row) => row.id === selectedWorkspaceId);
  const householdSelected = selected?.kind === 'household';

  async function loadWorkspaces() {
    const response = await fetch('/api/workspaces', { credentials: 'include' });
    if (!response.ok) {
      setError('Could not load workspaces.');
      return;
    }
    const payload = (await response.json()) as {
      workspaces: WorkspaceSummary[];
    };
    setWorkspaces(payload.workspaces);
    if (!selectedWorkspaceId) {
      const personal = payload.workspaces.find(
        (row) => row.kind === 'personal',
      );
      if (personal) {
        onSelectWorkspace(personal);
      }
    }
  }

  async function loadHousehold(
    workspaceId: string,
    isCancelled: () => boolean = () => false,
  ) {
    const response = await fetch(`/api/households/${workspaceId}`, {
      credentials: 'include',
    });
    if (isCancelled()) {
      return;
    }
    if (!response.ok) {
      setDetail(null);
      return;
    }
    const nextDetail = (await response.json()) as HouseholdDetail;
    if (isCancelled()) {
      return;
    }
    setDetail(nextDetail);
    const books = await fetch('/api/ledger/transactions', {
      credentials: 'include',
      headers: { 'x-monvra-workspace': workspaceId },
    });
    if (isCancelled()) {
      return;
    }
    if (!books.ok) {
      setTransactions([]);
      return;
    }
    const payload = (await books.json()) as {
      transactions: ListedTransaction[];
    };
    if (isCancelled()) {
      return;
    }
    setTransactions(payload.transactions);
    const nextComments: Record<string, Comment[]> = {};
    for (const transaction of payload.transactions) {
      const commentResponse = await fetch(
        `/api/ledger/transactions/${transaction.id}/comments`,
        {
          credentials: 'include',
          headers: { 'x-monvra-workspace': workspaceId },
        },
      );
      if (commentResponse.ok) {
        const commentPayload = (await commentResponse.json()) as {
          comments: Comment[];
        };
        nextComments[transaction.id] = commentPayload.comments;
      }
    }
    if (isCancelled()) {
      return;
    }
    setComments(nextComments);
  }

  useEffect(() => {
    void loadWorkspaces();
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (householdSelected && selectedWorkspaceId) {
      void loadHousehold(selectedWorkspaceId, () => cancelled);
      return () => {
        cancelled = true;
      };
    }
    setDetail(null);
    setTransactions([]);
    setComments({});
    return () => {
      cancelled = true;
    };
  }, [householdSelected, selectedWorkspaceId]);

  async function createHousehold(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch('/api/households', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: householdName }),
    });
    setPending(false);
    if (!response.ok) {
      setError('Could not create the household.');
      return;
    }
    const created = (await response.json()) as WorkspaceSummary;
    setHouseholdName('');
    await loadWorkspaces();
    onSelectWorkspace({ ...created, kind: 'household', role: 'owner' });
  }

  async function inviteMember(event: FormEvent) {
    event.preventDefault();
    if (!selectedWorkspaceId) {
      return;
    }
    setPending(true);
    setError(null);
    const response = await fetch(
      `/api/households/${selectedWorkspaceId}/invitations`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      },
    );
    setPending(false);
    if (!response.ok) {
      setError('Could not create the invitation.');
      return;
    }
    const invitation = (await response.json()) as { token: string };
    setCopiedToken(invitation.token);
    setInviteEmail('');
    await loadHousehold(selectedWorkspaceId);
  }

  async function copyToken() {
    if (!copiedToken) {
      return;
    }
    await navigator.clipboard.writeText(copiedToken);
  }

  async function acceptInvitation(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch('/api/households/invitations/accept', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: acceptToken }),
    });
    setPending(false);
    if (!response.ok) {
      setError('Could not accept the invitation.');
      return;
    }
    setAcceptToken('');
    await loadWorkspaces();
  }

  async function changeRole(member: Member, role: Member['role']) {
    if (!selectedWorkspaceId || role === 'owner') {
      return;
    }
    const response = await fetch(
      `/api/households/${selectedWorkspaceId}/members/${member.userId}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role, revision: member.revision }),
      },
    );
    if (response.status === 409) {
      const payload = (await response.json()) as { current?: Member };
      setError(
        `Membership changed. Current role is ${payload.current?.role ?? member.role}.`,
      );
      await loadHousehold(selectedWorkspaceId);
      return;
    }
    if (!response.ok) {
      setError('Could not change that role.');
      return;
    }
    await loadHousehold(selectedWorkspaceId);
    await loadWorkspaces();
  }

  async function removeMember(member: Member) {
    if (!selectedWorkspaceId) {
      return;
    }
    const response = await fetch(
      `/api/households/${selectedWorkspaceId}/members/${member.userId}`,
      {
        method: 'DELETE',
        credentials: 'include',
      },
    );
    if (!response.ok) {
      setError('Could not remove that member.');
      return;
    }
    await loadHousehold(selectedWorkspaceId);
    await loadWorkspaces();
  }

  async function transferOwnership(member: Member) {
    if (!selectedWorkspaceId || !detail) {
      return;
    }
    const response = await fetch(
      `/api/households/${selectedWorkspaceId}/transfer`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          userId: member.userId,
          revision: detail.revision,
        }),
      },
    );
    if (response.status === 409) {
      setError('Household changed. Review the current members and try again.');
      await loadHousehold(selectedWorkspaceId);
      return;
    }
    if (!response.ok) {
      setError('Could not transfer ownership.');
      return;
    }
    await loadHousehold(selectedWorkspaceId);
    await loadWorkspaces();
  }

  async function leaveOrDeleteHousehold() {
    if (!selectedWorkspaceId || !detail) {
      return;
    }
    const self = detail.members.find(
      (member) =>
        currentEmail &&
        member.email.toLowerCase() === currentEmail.toLowerCase(),
    );
    const response =
      detail.role === 'owner'
        ? await fetch(`/api/households/${selectedWorkspaceId}`, {
            method: 'DELETE',
            credentials: 'include',
          })
        : await fetch(
            `/api/households/${selectedWorkspaceId}/members/${self?.userId ?? ''}`,
            {
              method: 'DELETE',
              credentials: 'include',
            },
          );
    if (!response.ok) {
      setError(
        detail.role === 'owner'
          ? 'Could not delete the household.'
          : 'Could not leave the household.',
      );
      return;
    }
    await loadWorkspaces();
    const personal = (await (
      await fetch('/api/workspaces', { credentials: 'include' })
    ).json()) as { workspaces: WorkspaceSummary[] };
    const next = personal.workspaces.find((row) => row.kind === 'personal');
    if (next) {
      onSelectWorkspace(next);
    }
  }

  async function addComment(transactionId: string, event: FormEvent) {
    event.preventDefault();
    const body = commentDrafts[transactionId]?.trim();
    if (!body) {
      return;
    }
    const response = await fetch(
      `/api/ledger/transactions/${transactionId}/comments`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          ...(selectedWorkspaceId
            ? { 'x-monvra-workspace': selectedWorkspaceId }
            : {}),
        },
        body: JSON.stringify({ body }),
      },
    );
    if (!response.ok) {
      setError('Could not add the comment.');
      return;
    }
    setCommentDrafts((current) => ({ ...current, [transactionId]: '' }));
    if (selectedWorkspaceId) {
      await loadHousehold(selectedWorkspaceId);
    }
  }

  return (
    <section id="household" className="flex flex-col gap-4">
      <div>
        <h2 className="font-serif text-3xl text-ink">Household</h2>
        <p className="mt-2 max-w-2xl text-muted">
          {privatePilot
            ? 'Personal books stay private. Invitations are unavailable in this private pilot.'
            : 'Personal books stay private. A new household starts empty. Invite someone with a copied token. Monvra does not send invite email.'}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-ink">
          {error}
        </p>
      ) : null}
      <label
        className="flex flex-col gap-2 text-sm text-ink"
        htmlFor="workspace-switcher"
      >
        Workspace
        <select
          id="workspace-switcher"
          className={selectClass}
          value={selectedWorkspaceId ?? ''}
          onChange={(event) => {
            const next = workspaces?.find(
              (row) => row.id === event.target.value,
            );
            if (next) {
              onSelectWorkspace(next);
            }
          }}
        >
          {(workspaces ?? []).map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.kind === 'personal' ? 'Personal' : workspace.name} ·{' '}
              {workspace.role}
            </option>
          ))}
        </select>
      </label>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => void createHousehold(event)}
      >
        <Input
          id="household-name"
          label="Household name"
          value={householdName}
          onChange={(event) => setHouseholdName(event.target.value)}
        />
        <Button type="submit" disabled={pending || householdName.trim() === ''}>
          Create household
        </Button>
      </form>
      {!privatePilot ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => void acceptInvitation(event)}
        >
          <Input
            id="accept-token"
            label="Invitation token"
            value={acceptToken}
            onChange={(event) => setAcceptToken(event.target.value)}
          />
          <Button type="submit" disabled={pending || acceptToken.trim() === ''}>
            Accept invitation
          </Button>
        </form>
      ) : null}
      {!householdSelected ? (
        <EmptyState
          title="Personal workspace"
          description="Household books stay closed until you create or join a household and switch to it."
        />
      ) : null}
      {householdSelected && transactions.length === 0 ? (
        <EmptyState
          title="No household books yet"
          description="This household is empty. Posted household figures will appear here after a member records them."
        />
      ) : null}
      {householdSelected && detail ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink">
            Your role: <span className="font-medium">{detail.role}</span>
          </p>
          <ul className="flex flex-col gap-3 text-sm text-ink">
            {detail.members.map((member) => (
              <li key={member.userId} className="flex flex-col gap-2">
                <p>
                  {member.email} · {member.role}
                </p>
                {canManage(detail.role) && member.role !== 'owner' ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <label
                      className="flex flex-col gap-2 text-sm text-ink"
                      htmlFor={`role-${member.userId}`}
                    >
                      Role for {member.email}
                      <select
                        id={`role-${member.userId}`}
                        className={selectClass}
                        value={member.role}
                        onChange={(event) =>
                          void changeRole(
                            member,
                            event.target.value as Member['role'],
                          )
                        }
                      >
                        <option value="administrator">administrator</option>
                        <option value="editor">editor</option>
                        <option value="viewer">viewer</option>
                      </select>
                    </label>
                    <Button
                      variant="outline"
                      onClick={() => void removeMember(member)}
                    >
                      Remove {member.email}
                    </Button>
                    {!privatePilot && detail.role === 'owner' ? (
                      <Button
                        variant="outline"
                        onClick={() => void transferOwnership(member)}
                      >
                        Transfer ownership to {member.email}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {detail.role === 'owner' || detail.members.length > 0 ? (
            <Button
              variant="outline"
              onClick={() => void leaveOrDeleteHousehold()}
            >
              {detail.role === 'owner' ? 'Delete household' : 'Leave household'}
            </Button>
          ) : null}
          {!privatePilot && canManage(detail.role) ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => void inviteMember(event)}
            >
              <Input
                id="invite-email"
                label="Invitee email"
                type="email"
                value={inviteEmail}
                onChange={(event) => setInviteEmail(event.target.value)}
              />
              <label
                className="flex flex-col gap-2 text-sm text-ink"
                htmlFor="invite-role"
              >
                Invite role
                <select
                  id="invite-role"
                  className={selectClass}
                  value={inviteRole}
                  onChange={(event) =>
                    setInviteRole(
                      event.target.value as
                        'administrator' | 'editor' | 'viewer',
                    )
                  }
                >
                  <option value="administrator">administrator</option>
                  <option value="editor">editor</option>
                  <option value="viewer">viewer</option>
                </select>
              </label>
              <Button
                type="submit"
                disabled={pending || inviteEmail.trim() === ''}
              >
                Create invitation
              </Button>
            </form>
          ) : null}
          {copiedToken ? (
            <div className="rounded-[var(--radius-control)] border border-line bg-surface p-4">
              <p className="text-sm text-ink">
                Copy this token once. Monvra does not send invite email.
              </p>
              <p className="mt-2 break-all font-mono text-sm">{copiedToken}</p>
              <Button
                className="mt-3"
                variant="outline"
                onClick={() => void copyToken()}
              >
                Copy token
              </Button>
            </div>
          ) : null}
          {detail.role === 'viewer' ? (
            <p className="text-sm text-muted">
              A viewer can read household books, reports, and comments. Writes
              stay closed.
            </p>
          ) : null}
          {transactions.map((transaction) => (
            <div
              key={transaction.id}
              className="rounded-[var(--radius-control)] border border-line bg-surface p-4"
            >
              <p className="font-medium text-ink">
                {transaction.payee || 'Posted transaction'}
              </p>
              <ul className="mt-2 flex flex-col gap-1 text-sm text-ink">
                {(comments[transaction.id] ?? []).map((comment) => (
                  <li key={comment.id}>{comment.body}</li>
                ))}
              </ul>
              {canWrite(detail.role) ? (
                <form
                  className="mt-3 flex flex-col gap-2"
                  onSubmit={(event) => void addComment(transaction.id, event)}
                >
                  <Input
                    id={`comment-${transaction.id}`}
                    label="Comment"
                    value={commentDrafts[transaction.id] ?? ''}
                    onChange={(event) =>
                      setCommentDrafts((current) => ({
                        ...current,
                        [transaction.id]: event.target.value,
                      }))
                    }
                  />
                  <Button type="submit">Add comment</Button>
                </form>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
