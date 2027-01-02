import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from 'react';
import { cn } from '../../lib/cn';
import { Button } from './button';
import { Icon } from './icon';

type OverlayProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
};

const focusable =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// The browser makes the page behind inert, but lets Tab move to its own
// toolbar. This keeps Tab inside the dialog.
function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const controls = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(focusable),
  ].filter((element) => !element.closest('[hidden]'));
  const from = event.shiftKey ? controls[0] : controls.at(-1);
  const to = event.shiftKey ? controls.at(-1) : controls[0];
  if (document.activeElement !== from) return;
  event.preventDefault();
  to?.focus();
}

function Dialog({
  onClose,
  title,
  actions,
  children,
  className,
}: Omit<OverlayProps, 'open'> & { className: string }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    // Strict mode runs this twice. The second run must keep the real opener.
    opener.current ??= document.activeElement;
    if (!dialog.current?.open) dialog.current?.showModal();
    return () => {
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onKeyDown={keepTabInside}
      // Escape. A file picker inside also sends `cancel`, which bubbles here.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      // A browser may close the dialog without a `cancel` it lets us stop.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'flex-col border-outline-variant bg-surface text-on-surface transition-[opacity,translate] duration-surface-enter ease-surface-enter backdrop:bg-black/50 open:flex starting:opacity-0',
        className,
      )}
    >
      <header className="flex items-center justify-between gap-gutter-md border-b border-outline-variant px-gutter-lg py-gutter-sm">
        <h2 id={titleId} className="font-serif text-headline-md">
          {title}
        </h2>
        <Button
          variant="tertiary"
          aria-label="Close"
          onClick={onClose}
          className="min-w-11 px-0"
        >
          <Icon name="close" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-gutter-lg text-body-md">
        {children}
      </div>
      {actions ? (
        <footer className="flex flex-wrap justify-end gap-gutter-sm border-t border-outline-variant px-gutter-lg py-gutter-md">
          {actions}
        </footer>
      ) : null}
    </dialog>
  );
}

// A click outside does not close either overlay, so a form is not lost.
export function Modal({ open, ...props }: OverlayProps) {
  if (!open) return null;
  return (
    <Dialog
      {...props}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg rounded-md border starting:translate-y-2"
    />
  );
}

export function Drawer({ open, ...props }: OverlayProps) {
  if (!open) return null;
  return (
    <Dialog
      {...props}
      className="my-0 mr-0 ml-auto h-dvh max-h-none w-full max-w-md border-l starting:translate-x-8"
    />
  );
}
