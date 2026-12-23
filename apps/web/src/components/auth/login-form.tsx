import { useCallback, useState, type FormEvent } from 'react';
import { authClient } from '../../lib/auth-client';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { BotCheck, useTurnstileSiteKey } from './bot-protection';

type LoginResult = {
  twoFactorRedirect?: boolean;
};

type LoginFormProps = {
  onSignedIn?: (result: LoginResult) => void;
};

export function LoginForm({ onSignedIn }: LoginFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const siteKey = useTurnstileSiteKey();
  const onCaptchaToken = useCallback((token: string | null) => {
    setCaptchaToken(token);
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');

    if (!email || !password) {
      setError('Email and password are required.');
      return;
    }
    if (siteKey && !captchaToken) {
      setError('Complete the bot check and try again.');
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          ...(captchaToken ? { 'x-captcha-response': captchaToken } : {}),
        },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json()) as LoginResult;

      if (!response.ok) {
        setError('Could not sign in. Check the details and try again.');
        return;
      }

      onSignedIn?.(payload);
    } catch {
      setError('Could not sign in. Check the details and try again.');
    } finally {
      setPending(false);
    }
  }

  async function signInWithPasskey() {
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        setError(
          'Could not sign in with a passkey. Use http://localhost and try again.',
        );
        return;
      }
      onSignedIn?.({});
    } catch {
      setError(
        'Could not sign in with a passkey. Use http://localhost and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Sign in</h2>
      <p className="mt-2 max-w-xl text-muted">
        Use the email and password for this account, or a registered passkey.
        Session credentials stay in HTTP-only cookies. A passkey still requires
        an authenticator code before the workspace opens. Use http://localhost
        for passkeys.
      </p>
      <form className="mt-6 flex max-w-md flex-col gap-4" onSubmit={onSubmit}>
        <Input
          id="login-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
        />
        <Input
          id="login-password"
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
        />
        <BotCheck
          siteKey={siteKey}
          missingCopy="Bot check is not configured. Sign-in is still rate-limited."
          onToken={onCaptchaToken}
        />
        {error ? (
          <p role="alert" className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? 'Signing in' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-4">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => void signInWithPasskey()}
        >
          Sign in with a passkey
        </Button>
      </div>
    </section>
  );
}
