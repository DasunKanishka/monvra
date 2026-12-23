import { useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type TotpChallengeFormProps = {
  onVerified?: () => void;
};

export function TotpChallengeForm({ onVerified }: TotpChallengeFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const code = String(
      new FormData(event.currentTarget).get('code') ?? '',
    ).trim();
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit authenticator code.');
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/auth/two-factor/verify-totp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (response.status === 429) {
        setError(
          'Too many failed attempts. The account is temporarily locked. Try again later.',
        );
        return;
      }
      if (!response.ok) {
        setError('Could not verify the authenticator code. Try again.');
        return;
      }
      onVerified?.();
    } catch {
      setError('Could not verify the authenticator code. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Second factor required</h2>
      <p className="mt-2 max-w-xl text-muted">
        Password sign-in is not enough. Enter an authenticator code before the
        workspace opens.
      </p>
      <form className="mt-6 flex max-w-md flex-col gap-4" onSubmit={onSubmit}>
        <Input
          id="challenge-code"
          name="code"
          label="Authenticator code"
          inputMode="numeric"
          autoComplete="one-time-code"
        />
        {error ? (
          <p role="alert" className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? 'Verifying' : 'Verify code'}
        </Button>
      </form>
    </section>
  );
}
