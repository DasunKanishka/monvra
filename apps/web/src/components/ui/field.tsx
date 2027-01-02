import type { ReactNode } from 'react';
import { clsx } from 'clsx';

export type FieldText = {
  hint?: ReactNode;
  error?: ReactNode;
};

export const fieldClass =
  'min-h-11 rounded-sm border border-outline bg-surface px-3 text-body-md text-on-surface disabled:cursor-not-allowed disabled:bg-surface-container-high disabled:text-on-surface-variant';

// Ties the hint and error below a control to it for assistive technology.
export function describeField(
  id: string,
  { hint, error }: FieldText,
  describedBy?: string,
) {
  return {
    'aria-describedby':
      clsx(describedBy, hint && `${id}-hint`, error && `${id}-error`) ||
      undefined,
    'aria-invalid': error ? true : undefined,
  };
}

export function FieldMessages({ id, hint, error }: FieldText & { id: string }) {
  return (
    <>
      {hint ? (
        <p id={`${id}-hint`} className="text-body-md text-on-surface-variant">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-label-lg text-error">
          {error}
        </p>
      ) : null}
    </>
  );
}

// The messages sit outside the label, so they do not become part of its name.
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: FieldText & { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-gutter-sm">
      <label className="text-body-md text-on-surface" htmlFor={id}>
        {label}
      </label>
      {children}
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
