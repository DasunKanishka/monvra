import { useEffect, useState } from 'react';

export function BackupStatus() {
  const [warning, setWarning] = useState<'failed' | 'overdue' | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/backup-status', {
          credentials: 'include',
          cache: 'no-store',
        });
        if (cancelled) return;
        if (response.status === 204 || response.status === 403) {
          setWarning(null);
          return;
        }
        if (!response.ok) return;
        const payload = (await response.json()) as {
          warning?: boolean;
          state?: string;
        };
        if (!cancelled) {
          setWarning(
            payload.warning
              ? payload.state === 'failed'
                ? 'failed'
                : 'overdue'
              : null,
          );
        }
      } catch {
        // Keep the previous state if a periodic check cannot reach the server.
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  if (!warning) return null;
  return (
    <div
      role="alert"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-4 text-ink"
    >
      <p className="font-medium">Backup needs attention</p>
      <p className="mt-1 text-sm">
        {warning === 'failed'
          ? 'The latest backup failed. Check the backup storage and run a new backup.'
          : 'There is no successful backup from the last 36 hours. Check the backup schedule and run a new backup.'}
      </p>
    </div>
  );
}
