import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const primary =
  'border-transparent bg-primary text-on-primary enabled:hover:opacity-90';
// The design draws a fainter border. This one keeps the 3:1 control contrast
// recorded in docs/accessibility/AUDIT.md.
const secondary =
  'border-outline bg-surface text-on-surface enabled:hover:bg-surface-container';
const filledDisabled =
  'disabled:border-outline-variant disabled:bg-surface-container-high disabled:text-on-surface-variant';

const buttonVariants = cva(
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-gutter-sm rounded-sm border px-gutter-md py-gutter-sm text-label-lg transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: [primary, filledDisabled],
        secondary,
        tertiary:
          'border-transparent bg-transparent px-gutter-sm text-on-surface-variant enabled:hover:bg-surface enabled:hover:text-on-surface',
        success: [
          'border-transparent bg-success text-on-success enabled:hover:opacity-90',
          filledDisabled,
        ],
        warning: [
          'border-warning bg-warning-container text-on-warning-container enabled:hover:opacity-90',
          filledDisabled,
        ],
        error: [
          'border-error bg-error-container text-on-error-container enabled:hover:bg-error enabled:hover:text-on-error',
          filledDisabled,
        ],
        // Needs an aria-label, because the icon has no text.
        icon: [secondary, 'min-w-11 px-0'],
        // Names used before the design's variants existed.
        default: [primary, filledDisabled],
        outline: secondary,
      },
    },
    defaultVariants: {
      variant: 'primary',
    },
  },
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants>;

export function Button({
  className,
  variant,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant }), className)}
      {...props}
    />
  );
}
