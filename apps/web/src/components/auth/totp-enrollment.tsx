import { useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { TotpQr } from './totp-qr';

type EnrollmentPayload = {
  totpURI?: string;
  backupCodes?: string[];
};

type TotpEnrollmentFormProps = {
  onEnrolled?: () => void;
};

function secretFromUri(uri: string): string | null {
  return uri.match(/[?&]secret=([^&]+)/i)?.[1] ?? null;
}

export function TotpEnrollmentForm({ onEnrolled }: TotpEnrollmentFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [totpURI, setTotpURI] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [codesStored, setCodesStored] = useState(false);

  async function startEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const password = String(
      new FormData(event.currentTarget).get('password') ?? '',
    );
    if (!password) {
      setError('Password is required to start enrollment.');
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/auth/two-factor/enable', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password, method: 'totp' }),
      });
      const payload = (await response.json()) as EnrollmentPayload;
      if (!response.ok || !payload.totpURI || !payload.backupCodes?.length) {
        setError('Could not start authenticator enrollment. Try again.');
        return;
      }
      setTotpURI(payload.totpURI);
      setBackupCodes(payload.backupCodes);
    } catch {
      setError('Could not start authenticator enrollment. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function verifyEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!codesStored) {
      setError('Store the backup codes before verifying the authenticator.');
      return;
    }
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
      if (!response.ok) {
        setError('Could not verify the authenticator code. Try again.');
        return;
      }
      onEnrolled?.();
    } catch {
      setError('Could not verify the authenticator code. Try again.');
    } finally {
      setPending(false);
    }
  }

  const secret = totpURI ? secretFromUri(totpURI) : null;

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Enroll an authenticator</h2>
      <p className="mt-2 max-w-xl text-muted">
        Scan the local QR code, store the backup codes, and verify a current
        authenticator code before the workspace opens.
      </p>
      {!totpURI ? (
        <form
          className="mt-6 flex max-w-md flex-col gap-4"
          onSubmit={startEnrollment}
        >
          <Input
            id="enroll-password"
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
          />
          {error ? (
            <p role="alert" className="text-sm text-ink">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending}>
            {pending ? 'Starting enrollment' : 'Start enrollment'}
          </Button>
        </form>
      ) : (
        <div className="mt-6 flex flex-col gap-6">
          <TotpQr uri={totpURI} />
          {secret ? (
            <p className="text-sm text-ink">
              Manual setup key: <span className="font-mono">{secret}</span>
            </p>
          ) : null}
          <div>
            <h3 className="font-medium text-ink">Backup codes</h3>
            <p className="mt-1 text-sm text-muted">
              Store these codes now. They are shown once and can recover the
              account if the authenticator is lost.
            </p>
            <ul className="mt-3 grid gap-1 font-mono text-sm text-ink">
              {backupCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
          </div>
          <form
            className="flex max-w-md flex-col gap-4"
            onSubmit={verifyEnrollment}
          >
            <label className="flex items-start gap-2 text-sm text-ink">
              <input
                className="mt-1"
                type="checkbox"
                checked={codesStored}
                onChange={(event) => setCodesStored(event.target.checked)}
              />
              I have stored these backup codes
            </label>
            <Input
              id="enroll-code"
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
            <Button type="submit" disabled={pending || !codesStored}>
              {pending ? 'Verifying' : 'Verify authenticator'}
            </Button>
          </form>
        </div>
      )}
    </section>
  );
}
