import { useEffect, useRef, useState } from 'react';

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: { sitekey: string; callback: (token: string) => void },
  ) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const scriptSrc =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-monvra-turnstile]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('turnstile')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    // Source: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
    script.src = scriptSrc;
    script.defer = true;
    script.dataset.monvraTurnstile = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('turnstile'));
    document.head.appendChild(script);
  });
}

export function useTurnstileSiteKey(): string | null {
  const [siteKey, setSiteKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(
      fetch('/api/bot-protection', { credentials: 'include' }),
    )
      .then(async (response) => {
        if (!response?.ok) {
          return { turnstileSiteKey: null };
        }
        return (await response.json()) as { turnstileSiteKey?: string | null };
      })
      .then((payload) => {
        if (!cancelled) {
          setSiteKey(payload.turnstileSiteKey ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSiteKey(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return siteKey;
}

export function BotCheck({
  siteKey,
  missingCopy,
  onToken,
}: {
  siteKey: string | null;
  missingCopy: string;
  onToken: (token: string | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!siteKey || !containerRef.current) {
      onToken(null);
      return;
    }
    let widgetId: string | undefined;
    let cancelled = false;
    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) {
          return;
        }
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (nextToken) => onToken(nextToken),
        });
      })
      .catch(() => onToken(null));
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [onToken, siteKey]);

  if (!siteKey) {
    return <p className="text-sm text-muted">{missingCopy}</p>;
  }

  return <div ref={containerRef} className="min-h-16" aria-label="Bot check" />;
}
