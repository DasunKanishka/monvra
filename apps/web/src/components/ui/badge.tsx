import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const badgeVariants = cva(
  'inline-flex items-center justify-center gap-gutter-xs rounded-xs px-gutter-sm py-gutter-xs text-label-sm whitespace-nowrap',
  {
    variants: {
      variant: {
        numeric: 'bg-surface-container-high text-on-surface tabular-nums',
        success: 'bg-success-container text-on-success-container',
        warning: 'bg-warning-container text-on-warning-container',
        error: 'bg-error-container text-on-error-container',
      },
    },
    defaultVariants: {
      variant: 'numeric',
    },
  },
);

type BadgeProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof badgeVariants>;

// The design gives badges role="status". That would make every badge a live
// region, so a caller adds it only where a change must be announced.
export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

// Uses `secondary`, because the design's light brass is below 3:1 on the page.
export function BadgeDot({ label }: { label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-block size-2 rounded-full bg-secondary"
    />
  );
}
