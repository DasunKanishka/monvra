import { useEffect, useState, type FormEvent } from 'react';
import { authClient } from '../../lib/auth-client';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type ListedSession = {
  id: string;
  userAgent?: string | null;
  current?: boolean;
};

export function AccountSettings() {
  const [sessions, setSessions] = useState<ListedSession[]>([]);
  const [passkeys, setPasskeys] = useState<
    Array<{ id: string; name?: string | null }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [passkeyPending, setPasskeyPending] = useState(false);

  async function loadSessions() {
    const response = await fetch('/api/sessions', { credentials: 'include' });
    if (!response.ok) {
      setError('Could not load sessions.');
      return;
    }
    const payload = (await response.json()) as { sessions?: ListedSession[] };
    setSessions(payload.sessions ?? []);
  }

  async function loadPasskeys() {
    const response = await fetch('/api/auth/passkey/list-user-passkeys', {
      credentials: 'include',
    });
    if (!response.ok) {
      return;
    }
    const payload = (await response.json()) as Array<{
      id: string;
      name?: string | null;
    }>;
    setPasskeys(Array.isArray(payload) ? payload : []);
  }

  useEffect(() => {
    void loadSessions();
    void loadPasskeys();
  }, []);

  async function addPasskey() {
    setError(null);
    setPasskeyPending(true);
    try {
      const result = await authClient.passkey.addPasskey({
        name: 'This device',
      });
      if (result.error) {
        setError(
          'Could not add a passkey. Use http://localhost and try again from this browser.',
        );
        return;
      }
      await loadPasskeys();
    } catch {
      setError(
        'Could not add a passkey. Use http://localhost and try again from this browser.',
      );
    } finally {
      setPasskeyPending(false);
    }
  }

  async function revokeSession(id: string) {
    setError(null);
    const response = await fetch(`/api/sessions/${id}/revoke`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!response.ok) {
      setError('Could not revoke that session.');
      return;
    }
    await loadSessions();
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get('currentPassword') ?? '');
    const newPassword = String(form.get('newPassword') ?? '');
    const revokeOtherSessions = form.get('revokeOtherSessions') === 'on';
    if (!currentPassword || newPassword.length < 12) {
      setError(
        'Enter the current password and a new password of at least 12 characters.',
      );
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          revokeOtherSessions,
        }),
      });
      if (!response.ok) {
        setError(
          'Could not change the password. Check the current password and try again.',
        );
        return;
      }
      event.currentTarget.reset();
      await loadSessions();
    } catch {
      setError(
        'Could not change the password. Check the current password and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Account settings</h2>
      <h3 className="mt-4 font-medium text-ink">Passkeys</h3>
      <p className="mt-2 max-w-xl text-sm text-muted">
        A passkey does not replace the authenticator code. TOTP is still
        required before the workspace opens. Passkeys work on http://localhost,
        not on 127.0.0.1.
      </p>
      <ul className="mt-3 flex flex-col gap-2 text-sm text-ink">
        {passkeys.map((passkey) => (
          <li key={passkey.id}>{passkey.name?.trim() || 'Passkey'}</li>
        ))}
      </ul>
      <div className="mt-3">
        <Button
          variant="outline"
          disabled={passkeyPending}
          onClick={() => void addPasskey()}
        >
          {passkeyPending ? 'Adding a passkey' : 'Add a passkey'}
        </Button>
      </div>
      <h3 className="mt-6 font-medium text-ink">Active sessions</h3>
      <ul className="mt-3 flex flex-col gap-3">
        {sessions.map((session) => {
          const label = session.userAgent?.trim() || 'Unknown device';
          return (
            <li
              key={session.id}
              className="flex items-center justify-between gap-3 text-sm text-ink"
            >
              <span>
                {label}
                {session.current ? ' · this device' : ''}
              </span>
              {session.current ? null : (
                <Button
                  variant="outline"
                  onClick={() => void revokeSession(session.id)}
                >
                  {`Revoke ${label}`}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="mt-6 flex max-w-md flex-col gap-4"
        onSubmit={changePassword}
      >
        <Input
          id="current-password"
          name="currentPassword"
          label="Current password"
          type="password"
          autoComplete="current-password"
        />
        <Input
          id="new-password"
          name="newPassword"
          label="New password"
          type="password"
          autoComplete="new-password"
        />
        <label className="flex items-start gap-2 text-sm text-ink">
          <input className="mt-1" type="checkbox" name="revokeOtherSessions" />
          Revoke other sessions
        </label>
        {error ? (
          <p role="alert" className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? 'Changing password' : 'Change password'}
        </Button>
      </form>
    </section>
  );
}
