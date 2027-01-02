import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const cell = 'px-gutter-md py-gutter-sm';
const numericCell = 'whitespace-nowrap text-right tabular-nums';

// Takes plain thead, tbody, and tr. The label names the scroll area, which the
// keyboard must be able to reach on a narrow screen.
export function Table({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="w-full overflow-x-auto rounded border border-outline-variant bg-surface"
    >
      <table className="w-full border-collapse text-left text-on-surface [&>tbody]:divide-y [&>tbody]:divide-outline-variant [&>tbody>tr]:transition-colors [&>tbody>tr]:hover:bg-surface-container [&>thead]:border-b [&>thead]:border-outline-variant [&>thead]:bg-surface-container">
        {children}
      </table>
    </div>
  );
}

export function TableHeader({
  numeric,
  className,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(cell, 'text-label-md', numeric && numericCell, className)}
      {...props}
    />
  );
}

export function TableCell({
  numeric,
  className,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      className={cn(
        cell,
        numeric ? [numericCell, 'text-body-sm'] : 'text-body-md',
        className,
      )}
      {...props}
    />
  );
}
