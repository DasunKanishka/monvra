type EmptyStateProps = {
  title: string;
  description: string;
};

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <section className="rounded border border-outline-variant bg-surface p-gutter-md sm:p-gutter-lg">
      <h2 className="font-serif text-headline-lg text-on-surface">{title}</h2>
      <p className="mt-gutter-sm max-w-xl text-body-lg text-on-surface-variant">
        {description}
      </p>
    </section>
  );
}
