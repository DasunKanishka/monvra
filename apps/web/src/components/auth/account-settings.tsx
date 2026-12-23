import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type ListedSession = {
  id: string;
  userAgent?: string | null;
  current?: boolean;
};

export function AccountSettings() {
  const [sessions, setSessions] = useState<ListedSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function loadSessions() {
    const response = await fetch('/api/sessions', { credentials: 'include' });
    if (!response.ok) {
      setError('Could not load sessions.');
      return;
    }
    const payload = (await response.json()) as { sessions?: ListedSession[] };
    setSessions(payload.sessions ?? []);
  }

  useEffect(() => {
    void loadSessions();
  }, []);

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
      <h3 className="mt-4 font-medium text-ink">Active sessions</h3>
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
