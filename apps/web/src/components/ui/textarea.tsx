import type { TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import { describeField, Field, fieldClass, type FieldText } from './field';

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> &
  FieldText & {
    id: string;
    label: string;
  };

export function Textarea({
  id,
  label,
  hint,
  error,
  className,
  'aria-describedby': describedBy,
  ...props
}: TextareaProps) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        className={cn(fieldClass, 'py-gutter-sm', className)}
        {...describeField(id, { hint, error }, describedBy)}
        {...props}
      />
    </Field>
  );
}
