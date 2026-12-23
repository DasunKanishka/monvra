type LoadingStateProps = {
  label: string;
};

export function LoadingState({ label }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="flex flex-col gap-3"
    >
      <span className="sr-only">{label}</span>
      <div className="h-4 w-40 animate-pulse rounded-[var(--radius-control)] bg-line" />
      <div className="h-4 w-64 animate-pulse rounded-[var(--radius-control)] bg-line" />
    </div>
  );
}
