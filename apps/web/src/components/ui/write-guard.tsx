import type { ReactNode } from 'react';

export function WriteGuard({
  readOnly,
  children,
}: {
  readOnly?: boolean;
  children: ReactNode;
}) {
  if (readOnly) {
    return null;
  }
  return children;
}
