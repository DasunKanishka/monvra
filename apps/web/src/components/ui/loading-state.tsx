type LoadingStateProps = {
  label: string;
};

export function LoadingState({ label }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="flex flex-col gap-gutter-sm"
    >
      <span className="sr-only">{label}</span>
      <div className="h-4 w-40 animate-pulse rounded-sm bg-outline-variant" />
      <div className="h-4 w-64 animate-pulse rounded-sm bg-outline-variant" />
    </div>
  );
}
