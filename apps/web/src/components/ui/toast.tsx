import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useRef,
  useState,
} from 'react';
import { cn } from '../../lib/cn';
import { Icon, type IconName } from './icon';

type ToastStatus = 'neutral' | 'success' | 'warning' | 'error';
type Toast = { id: number; message: string; status: ToastStatus };

const looks: Record<ToastStatus, { className: string; icon?: IconName }> = {
  neutral: { className: 'bg-surface-container-high text-on-surface' },
  success: {
    className: 'bg-success-container text-on-success-container',
    icon: 'check',
  },
  warning: {
    className: 'bg-warning-container text-on-warning-container',
    icon: 'warning',
  },
  error: {
    className: 'bg-error-container text-on-error-container',
    icon: 'error',
  },
};

const ToastContext = createContext<
  ((message: string, status?: ToastStatus) => void) | null
>(null);

// A toast stays until it is dismissed, so nobody has to read against a timer.
// The region is always present: a live region added with its text may be missed.
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const showToast = useCallback(
    (message: string, status: ToastStatus = 'neutral') => {
      const id = nextId.current++;
      setToasts((current) => [...current, { id, message, status }]);
    },
    [],
  );

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div
        role="status"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-gutter-md bottom-gutter-md z-50 flex flex-col items-end gap-gutter-sm"
      >
        {toasts.map(({ id, message, status }) => (
          <div
            key={id}
            className={cn(
              'pointer-events-auto flex w-full max-w-sm items-center gap-gutter-sm rounded border border-current/25 pl-gutter-md text-body-md transition-opacity duration-surface-enter ease-surface-enter starting:opacity-0',
              looks[status].className,
            )}
          >
            {looks[status].icon ? <Icon name={looks[status].icon} /> : null}
            <p className="min-w-0 flex-1 py-gutter-sm wrap-anywhere">
              {message}
            </p>
            <button
              type="button"
              aria-label={`Dismiss: ${message}`}
              onClick={() =>
                setToasts((current) =>
                  current.filter((toast) => toast.id !== id),
                )
              }
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm"
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const showToast = useContext(ToastContext);
  if (!showToast) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return showToast;
}
