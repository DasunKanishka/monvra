import type { InputHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import { describeField, Field, fieldClass, type FieldText } from './field';

type InputProps = InputHTMLAttributes<HTMLInputElement> &
  FieldText & {
    id: string;
    label: string;
  };

export function Input({
  id,
  label,
  hint,
  error,
  className,
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        className={cn(fieldClass, className)}
        {...describeField(id, { hint, error }, describedBy)}
        {...props}
      />
    </Field>
  );
}
