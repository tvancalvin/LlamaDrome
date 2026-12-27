import type { ToastState } from '../hooks/useToast';
import { cn } from '../lib/format';

export function ToastBanner({ toast }: { toast: ToastState | null }) {
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      className={cn('toast', `tone-${toast.tone}`)}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span
        className={cn(
          'toast-led',
          toast.tone === 'error' ? 'is-error' : toast.tone === 'success' ? 'is-success' : 'is-info',
        )}
        aria-hidden="true"
      />
      <span>{toast.message}</span>
    </div>
  );
}
