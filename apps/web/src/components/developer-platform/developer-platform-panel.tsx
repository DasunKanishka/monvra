import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { Input } from '../ui/input';

type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scope: 'ledger:read' | 'ledger:write';
  createdAt: string;
  revokedAt: string | null;
};

type Webhook = {
  id: string;
  url: string;
  eventTypes: string[];
  createdAt: string;
  disabledAt: string | null;
};

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

export function DeveloperPlatformPanel() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const [keyResponse, webhookResponse] = await Promise.all([
      fetch('/api/developer-platform/keys', { credentials: 'include' }),
      fetch('/api/developer-platform/webhooks', { credentials: 'include' }),
    ]);
    if (!keyResponse.ok || !webhookResponse.ok) {
      setError('Could not load developer-platform records.');
      return;
    }
    const keyBody = (await keyResponse.json()) as { keys: ApiKey[] };
    const webhookBody = (await webhookResponse.json()) as {
      webhooks: Webhook[];
    };
    setKeys(keyBody.keys);
    setWebhooks(webhookBody.webhooks);
  }

  useEffect(() => {
    void load();
  }, []);

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch('/api/developer-platform/keys', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: String(form.get('name') ?? ''),
        scope: String(form.get('scope') ?? 'ledger:read'),
      }),
    });
    if (!response.ok) {
      setError('Could not create the API key.');
      return;
    }
    const body = (await response.json()) as { token: string };
    setCreatedToken(body.token);
    formElement.reset();
    await load();
  }

  async function revokeKey(id: string) {
    setError(null);
    const response = await fetch(`/api/developer-platform/keys/${id}/revoke`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!response.ok) {
      setError('Could not revoke the API key.');
      return;
    }
    await load();
  }

  async function createWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch('/api/developer-platform/webhooks', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: String(form.get('url') ?? ''),
        eventTypes: ['transaction.posted', 'transaction.reversed'],
      }),
    });
    if (!response.ok) {
      setError('Could not register the webhook.');
      return;
    }
    const body = (await response.json()) as { signingSecret: string };
    setCreatedSecret(body.signingSecret);
    formElement.reset();
    await load();
  }

  async function disableWebhook(id: string) {
    setError(null);
    const response = await fetch(
      `/api/developer-platform/webhooks/${id}/disable`,
      {
        method: 'POST',
        credentials: 'include',
      },
    );
    if (!response.ok) {
      setError('Could not disable the webhook.');
      return;
    }
    await load();
  }

  return (
    <section
      id="developer-platform"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">Developer-platform</h2>
      <p className="mt-2 max-w-2xl text-muted">
        Create a scoped API key for the versioned ledger API. The plaintext key
        and webhook signing secret are shown once. Session cookies stay on the
        first-party app. Hardening, independent backups, and production deploy
        stay later.
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-ink">
          {error}
        </p>
      ) : null}

      <form className="mt-4 flex flex-col gap-3" onSubmit={createKey}>
        <Input id="api-key-name" label="Key name" name="name" required />
        <label
          className="flex flex-col gap-1 text-sm text-ink"
          htmlFor="api-key-scope"
        >
          Key scope
          <select
            id="api-key-scope"
            className={selectClass}
            name="scope"
            defaultValue="ledger:read"
          >
            <option value="ledger:read">ledger:read</option>
            <option value="ledger:write">ledger:write</option>
          </select>
        </label>
        <Button type="submit">Create API key</Button>
      </form>
      {createdToken ? (
        <p className="mt-3 text-sm text-ink">
          Copy this API key now. It will not be shown again:{' '}
          <span className="font-medium">{createdToken}</span>
        </p>
      ) : null}

      {keys.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No API keys yet"
            description="Create a key when you need a versioned ledger client. Monvra will not invent sample keys."
          />
        </div>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {keys.map((key) => (
            <li
              key={key.id}
              className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink"
            >
              <span>
                {key.name} · {key.prefix} · {key.scope}
                {key.revokedAt ? ' · revoked' : ''}
              </span>
              {key.revokedAt ? null : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void revokeKey(key.id)}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form className="mt-6 flex flex-col gap-3" onSubmit={createWebhook}>
        <Input id="webhook-url" label="Webhook URL" name="url" required />
        <Button type="submit">Register webhook</Button>
      </form>
      {createdSecret ? (
        <p className="mt-3 text-sm text-ink">
          Copy this signing secret now. It will not be shown again:{' '}
          <span className="font-medium">{createdSecret}</span>
        </p>
      ) : null}

      {webhooks.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No webhooks yet"
            description="Register an HTTPS endpoint, or a loopback URL on local dogfood. Delivery is best-effort."
          />
        </div>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {webhooks.map((webhook) => (
            <li
              key={webhook.id}
              className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink"
            >
              <span>
                {webhook.url}
                {webhook.disabledAt ? ' · disabled' : ''}
              </span>
              {webhook.disabledAt ? null : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void disableWebhook(webhook.id)}
                >
                  Disable
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-sm">
        <a className="text-ink underline" href="/api/v1/openapi.json">
          Versioned API docs
        </a>
      </p>
    </section>
  );
}
