import { useEffect, useState } from 'react';
import { ErrorState } from '../ui/error-state';
import { LoadingState } from '../ui/loading-state';

type HealthPayload = {
  ok: true;
  service: 'monvra-api';
  persistence: 'up' | 'down';
};

export function HealthStatus() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch('/health')
      .then(async (response) => {
        if (!response.ok) {
          throw new Error('Health request failed');
        }
        return (await response.json()) as HealthPayload;
      })
      .then((payload) => {
        if (!cancelled) {
          setHealth(payload);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <ErrorState
        title="Health check failed"
        description="The API did not return a health payload."
      />
    );
  }

  if (!health) {
    return <LoadingState label="Checking API health" />;
  }

  return (
    <p className="text-sm text-muted">
      {health.ok ? 'API healthy' : 'API unavailable'}
      {health.persistence === 'up'
        ? ' · Persistence reachable'
        : ' · Persistence unavailable'}
    </p>
  );
}
