type ErrorStateProps = {
  title: string;
  description: string;
};

export function ErrorState({ title, description }: ErrorStateProps) {
  return (
    <section
      role="alert"
      className="rounded-[var(--radius-control)] border border-line bg-surface p-6"
    >
      <h2 className="font-serif text-2xl text-ink">{title}</h2>
      <p className="mt-2 max-w-xl text-muted">{description}</p>
    </section>
  );
}
