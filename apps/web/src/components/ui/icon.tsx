import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

// Drawn for Monvra under the project licence, in place of the Material Symbols
// font the design loads from a CDN. Each fits a 24 by 24 box.
const shapes = {
  add: <path d="M12 5v14M5 12h14" />,
  'arrow-forward': <path d="M5 12h14M13 6l6 6-6 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5M12 16v.5" />
    </>
  ),
  link: <path d="M10 8H7.5a4 4 0 000 8H10M14 8h2.5a4 4 0 010 8H14M8.5 12h7" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  moon: <path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z" />,
  notifications: (
    <path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15zM10 20.5h4" />
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    </>
  ),
  sync: (
    <path d="M5 11a7 7 0 0112.5-3.5L20 10M20 5v5h-5M19 13a7 7 0 01-12.5 3.5L4 14M4 19v-5h5" />
  ),
  tune: <path d="M4 8h8M16 8h4M14 6v4M4 16h3M11 16h9M9 14v4" />,
  warning: <path d="M12 4l9 16H3zM12 10v4.5M12 17v.5" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof shapes;
export const iconNames = Object.keys(shapes) as IconName[];

// Give a label only when no text beside the icon says the same thing.
export function Icon({
  name,
  label,
  className,
}: {
  name: IconName;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('size-5 shrink-0', className)}
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      {shapes[name]}
    </svg>
  );
}
