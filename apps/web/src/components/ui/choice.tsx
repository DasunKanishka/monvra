import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { describeField, FieldMessages, type FieldText } from './field';

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode;
  hint?: ReactNode;
};

function Choice({
  type,
  id,
  label,
  hint,
  error,
  className,
  'aria-describedby': describedBy,
  ...props
}: ChoiceProps & FieldText & { type: 'checkbox' | 'radio' }) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  return (
    <div className="min-w-0">
      <label className="flex min-h-11 items-center gap-gutter-sm text-body-md text-on-surface">
        <input
          id={controlId}
          type={type}
          className={cn('size-4.5 shrink-0 accent-primary', className)}
          {...describeField(controlId, { hint, error }, describedBy)}
          {...props}
        />
        {label}
      </label>
      <FieldMessages id={controlId} hint={hint} error={error} />
    </div>
  );
}

export function Checkbox(props: ChoiceProps & FieldText) {
  return <Choice type="checkbox" {...props} />;
}

// An error about a set of radios belongs to the ChoiceGroup around them.
export function Radio(props: ChoiceProps) {
  return <Choice type="radio" {...props} />;
}

export function ChoiceGroup({
  legend,
  hint,
  error,
  children,
}: FieldText & { legend: string; children: ReactNode }) {
  const id = useId();
  return (
    <fieldset
      className="min-w-0"
      aria-describedby={describeField(id, { hint, error })['aria-describedby']}
    >
      <legend className="text-label-lg text-on-surface">{legend}</legend>
      {children}
      <FieldMessages id={id} hint={hint} error={error} />
    </fieldset>
  );
}
