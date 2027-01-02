type ErrorStateProps = {
  title: string;
  description: string;
};

export function ErrorState({ title, description }: ErrorStateProps) {
  return (
    <section
      role="alert"
      className="rounded border border-error bg-surface p-gutter-md sm:p-gutter-lg"
    >
      <h2 className="font-serif text-headline-lg text-on-surface">{title}</h2>
      <p className="mt-gutter-sm max-w-xl text-body-lg text-on-surface-variant">
        {description}
      </p>
    </section>
  );
}
