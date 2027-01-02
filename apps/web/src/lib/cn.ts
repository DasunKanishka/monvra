import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge only knows Tailwind's own names. Without these it takes a type
// size such as `text-label-lg` for a text colour and drops the real colour, and
// it keeps both of two conflicting paddings.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [
        'gutter-xs',
        'gutter-sm',
        'gutter-md',
        'gutter-lg',
        'gutter-xl',
        'section',
        'page',
      ],
      text: [
        'display-lg',
        'display-lg-mobile',
        'display-md',
        'headline-lg',
        'headline-md',
        'headline-sm',
        'title-md',
        'body-lg',
        'body-md',
        'body-sm',
        'label-lg',
        'label-md',
        'label-sm',
        'mono-sm',
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
