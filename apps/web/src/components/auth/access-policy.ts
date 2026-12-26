import { useEffect, useState } from 'react';

export type AccessPolicy = {
  privatePilot: boolean;
  registrationAvailable: boolean;
};

export function useAccessPolicy(): AccessPolicy | null {
  const [policy, setPolicy] = useState<AccessPolicy | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve()
      .then(() => fetch('/api/access-policy', { credentials: 'include' }))
      .then(async (response) => {
        if (!response?.ok) return null;
        return (await response.json()) as Partial<AccessPolicy> | null;
      })
      .then((payload) => {
        if (!cancelled && typeof payload?.privatePilot === 'boolean') {
          setPolicy({
            privatePilot: payload.privatePilot,
            registrationAvailable: payload.registrationAvailable === true,
          });
        }
      })
      .catch(() => {
        // The server enforces access even when this notice cannot be loaded.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return policy;
}
