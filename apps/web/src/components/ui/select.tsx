import type { SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import { describeField, Field, fieldClass, type FieldText } from './field';

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> &
  FieldText & {
    id: string;
    label: string;
  };

export function Select({
  id,
  label,
  hint,
  error,
  className,
  'aria-describedby': describedBy,
  ...props
}: SelectProps) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        className={cn(fieldClass, className)}
        {...describeField(id, { hint, error }, describedBy)}
        {...props}
      />
    </Field>
  );
}
