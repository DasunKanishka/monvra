import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  HTMLAttributes,
  ReactNode,
} from 'react';
import { cn } from '../../lib/cn';

const card =
  'flex flex-col justify-between gap-gutter-md rounded border border-outline-variant bg-surface p-gutter-lg';
const interactive =
  'w-full cursor-pointer gap-gutter-sm text-left text-on-surface transition-colors not-disabled:hover:border-brass-muted not-disabled:hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-50';

type CardProps = HTMLAttributes<HTMLElement> & { actions?: ReactNode };

export function Card({ actions, className, children, ...props }: CardProps) {
  return (
    <article className={cn(card, className)} {...props}>
      {children}
      {actions ? (
        <footer className="flex flex-wrap items-center justify-end gap-gutter-sm border-t border-outline-variant pt-gutter-md">
          {actions}
        </footer>
      ) : null}
    </article>
  );
}

export function CardLink({
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a className={cn(card, interactive, className)} {...props} />;
}

// A button may hold only phrasing content: use spans inside, not headings.
export function CardButton({
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(card, interactive, className)}
      {...props}
    />
  );
}
