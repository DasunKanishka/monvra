import { useEffect, useRef, useState } from 'react';
import { getSelectedWorkspaceId } from '../../lib/workspace';
import { Button } from '../ui/button';

export type AppliedReportFilters = {
  fromOn: string;
  toOn: string;
  accountId: string;
  categoryId: string;
  tagId: string;
};

export type AppliedReport = {
  filters: AppliedReportFilters;
  workspaceId: string | null;
};

const formats = [
  { extension: 'csv', label: 'CSV', type: 'text/csv' },
  { extension: 'json', label: 'JSON', type: 'application/json' },
  { extension: 'pdf', label: 'PDF', type: 'application/pdf' },
  {
    extension: 'xlsx',
    label: 'XLSX',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
] as const;

export function ReportDownloads({
  applied,
  disabled,
  filtersChanged,
}: {
  applied: AppliedReport | null;
  disabled: boolean;
  filtersChanged: boolean;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const pendingRef = useRef(false);
  const urls = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    mounted.current = true;
    const activeUrls = urls.current;
    return () => {
      mounted.current = false;
      for (const [url, timer] of activeUrls) {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      activeUrls.clear();
    };
  }, []);

  async function download(format: (typeof formats)[number]) {
    if (!applied || disabled || pendingRef.current) return;
    const workspaceId = applied.workspaceId;
    if (workspaceId !== getSelectedWorkspaceId()) return;
    pendingRef.current = true;
    setPending(format.extension);
    setError(null);
    const current = () =>
      mounted.current && workspaceId === getSelectedWorkspaceId();
    try {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(applied.filters)) {
        if (value) params.set(key, value);
      }
      const response = await fetch(
        `/api/reports/download.${format.extension}?${params.toString()}`,
        {
          credentials: 'include',
          cache: 'no-store',
          ...(workspaceId
            ? { headers: { 'x-monvra-workspace': workspaceId } }
            : {}),
        },
      );
      if (!current()) return;
      if (!response.ok) {
        let message = 'Could not download the report. Try again.';
        try {
          const body = (await response.json()) as {
            error?: { message?: string };
          };
          if (body.error?.message) message = body.error.message;
        } catch {
          // Keep the generic message when the server returns no JSON error.
        }
        if (current()) setError(message);
        return;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.split(';')[0]!.trim().toLowerCase() !== format.type) {
        throw new Error('Unexpected report content');
      }
      const blob = await response.blob();
      if (!current()) return;
      const disposition = response.headers.get('content-disposition') ?? '';
      const filename =
        /filename="([^"]+)"/.exec(disposition)?.[1] ??
        `monvra-report-${applied.filters.fromOn}-to-${applied.filters.toOn}.${format.extension}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        const timer = setTimeout(() => {
          URL.revokeObjectURL(url);
          urls.current.delete(url);
        }, 0);
        urls.current.set(url, timer);
      }
    } catch {
      if (current()) setError('Could not download the report. Try again.');
    } finally {
      pendingRef.current = false;
      if (mounted.current) setPending(null);
    }
  }

  return (
    <div className="mt-4">
      {filtersChanged && applied ? (
        <p className="mb-3 text-sm text-muted" role="status">
          You have unapplied filter changes. Downloads use the previously
          applied filters until you apply the changes.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {formats.map((format) => (
          <Button
            key={format.extension}
            variant="outline"
            disabled={disabled || !applied}
            aria-disabled={pending !== null || undefined}
            onClick={() => void download(format)}
          >
            Download {format.label}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted" role="status">
        {pending
          ? `Preparing ${formats.find((f) => f.extension === pending)!.label} download…`
          : ''}
      </p>
      {error ? (
        <p className="mt-2 text-sm text-ink" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
