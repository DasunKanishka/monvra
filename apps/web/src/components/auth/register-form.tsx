import { useCallback, useState, type FormEvent } from 'react';
import { useAccessPolicy } from './access-policy';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { BotCheck, useTurnstileSiteKey } from './bot-protection';

const MIN_PASSWORD_LENGTH = 12;

type RegisterFormProps = {
  onRegistered?: () => void;
};

export function RegisterForm({ onRegistered }: RegisterFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);
  const [pending, setPending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const siteKey = useTurnstileSiteKey();
  const policy = useAccessPolicy();
  const onCaptchaToken = useCallback((token: string | null) => {
    setCaptchaToken(token);
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');

    if (!name || !email) {
      setError('Name and email are required.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError('Password must be at least 12 characters.');
      return;
    }
    if (siteKey && !captchaToken) {
      setError('Complete the bot check and try again.');
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/auth/sign-up/email', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          ...(captchaToken ? { 'x-captcha-response': captchaToken } : {}),
        },
        body: JSON.stringify({ name, email, password }),
      });

      if (!response.ok) {
        setError(
          response.status === 403 && policy?.privatePilot
            ? 'Registration is unavailable in this private pilot. Only the owner can create the first account.'
            : 'Could not create the account. Check the details and try again.',
        );
        return;
      }

      setRegistered(true);
      onRegistered?.();
    } catch {
      setError(
        'Could not create the account. Check the details and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  if (registered) {
    return (
      <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
        <h2 className="font-serif text-2xl text-ink">
          Authenticator enrollment required
        </h2>
        <p className="mt-2 max-w-xl text-muted">
          The account exists. Enroll an authenticator and store backup codes
          before the workspace opens. The financial workspace is not available
          yet.
        </p>
      </section>
    );
  }

  if (policy?.privatePilot && !policy.registrationAvailable) {
    return (
      <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
        <h2 className="font-serif text-2xl text-ink">
          Registration is unavailable
        </h2>
        <p className="mt-2 max-w-xl text-muted">
          This private pilot is limited to its owner. If you already have an
          account, sign in.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Create an account</h2>
      <p className="mt-2 max-w-xl text-muted">
        {policy?.privatePilot
          ? 'This private pilot is limited to its owner. Only the owner can create the first account. After this, authenticator enrollment is required.'
          : 'Register with a name, email, and password. After this, authenticator enrollment is required.'}
      </p>
      <form className="mt-6 flex max-w-md flex-col gap-4" onSubmit={onSubmit}>
        <Input
          id="register-name"
          name="name"
          label="Name"
          autoComplete="name"
        />
        <Input
          id="register-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
        />
        <Input
          id="register-password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
        />
        <BotCheck
          siteKey={siteKey}
          missingCopy="Bot check is not configured. Registration is still rate-limited."
          onToken={onCaptchaToken}
        />
        {error ? (
          <p role="alert" className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? 'Creating account' : 'Create account'}
        </Button>
      </form>
    </section>
  );
}
