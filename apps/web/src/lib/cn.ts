import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Without these names, tailwind-merge takes a type size such as `text-label-lg`
// for a text colour and drops the real colour.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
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
