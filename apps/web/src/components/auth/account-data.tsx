import { useState, type FormEvent } from 'react';
import { deleteUserLedgerDrafts } from '../../lib/ledger-drafts';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type AccountDataProps = {
  userId?: string;
  onDeleted?: () => void;
};

export function AccountData({ userId, onDeleted }: AccountDataProps) {
  const [error, setError] = useState<string | null>(null);
  const [pendingExport, setPendingExport] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(false);

  async function exportIdentity() {
    setError(null);
    setPendingExport(true);
    try {
      const response = await fetch('/api/account/export', {
        credentials: 'include',
      });
      if (!response.ok) {
        setError('Could not export account data.');
        return;
      }
      const payload = await response.json();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'monvra-account-export.json';
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not export account data.');
    } finally {
      setPendingExport(false);
    }
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const password = String(
      new FormData(event.currentTarget).get('password') ?? '',
    );
    if (!password) {
      setError('Password confirmation is required to delete the account.');
      return;
    }

    setPendingDelete(true);
    try {
      const response = await fetch('/api/account/delete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        setError(
          'Could not delete the account. Check the password and try again.',
        );
        return;
      }
      if (userId) {
        try {
          deleteUserLedgerDrafts(userId);
        } catch {
          setError(
            'The account was deleted, but its drafts could not be removed from this device.',
          );
          return;
        }
      }
      onDeleted?.();
    } catch {
      setError(
        'Could not delete the account. Check the password and try again.',
      );
    } finally {
      setPendingDelete(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Account data</h2>
      <p className="mt-2 max-w-xl text-muted">
        Export includes identity, preference, FX, ledger, import, budget,
        planning, investment, business, intelligence, household, and
        developer-platform records. It does not include password hashes,
        authenticator secrets, backup codes, session tokens, or raw statement
        files.
      </p>
      <div className="mt-4">
        <Button
          variant="outline"
          disabled={pendingExport}
          onClick={() => void exportIdentity()}
        >
          {pendingExport ? 'Exporting account data' : 'Export account data'}
        </Button>
      </div>
      <p className="mt-4 max-w-xl text-sm text-muted">
        If the password and authenticator are both unavailable, recovery uses
        the documented local operator path on the dogfood database. Monvra does
        not send a reset email.
      </p>
      <form
        className="mt-6 flex max-w-md flex-col gap-4"
        onSubmit={deleteAccount}
      >
        <Input
          id="delete-account-password"
          name="password"
          label="Password to delete account"
          type="password"
          autoComplete="current-password"
        />
        {error ? (
          <p role="alert" className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pendingDelete}>
          {pendingDelete ? 'Deleting account' : 'Delete account'}
        </Button>
      </form>
    </section>
  );
}
