import type { InputHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
};

export function Input({ id, label, className, ...props }: InputProps) {
  return (
    <label className="flex flex-col gap-2 text-sm text-ink" htmlFor={id}>
      {label}
      <input
        id={id}
        className={cn(
          'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink',
          className,
        )}
        {...props}
      />
    </label>
  );
}
