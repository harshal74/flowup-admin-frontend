import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';

/** Shared loading / empty / error blocks so every list page behaves the same. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-12 text-secondary-500">
      <Loader2 className="w-5 h-5 animate-spin" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center text-secondary-500">
      <Inbox className="w-8 h-8 mb-2" />
      <p className="font-medium text-secondary-700 dark:text-secondary-200">{title}</p>
      {hint && <p className="text-sm mt-1">{hint}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 py-10 text-center">
      <AlertTriangle className="w-8 h-8 text-danger-500" />
      <p className="text-danger-600 dark:text-danger-400">{message}</p>
      {onRetry && <button type="button" className="btn btn-secondary" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/** Inline form error under a field. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="text-xs text-danger-600 mt-1">{message}</p>;
}

export const inr = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function StatusBadge({ status }: { status: string }) {
  const cls = status === 'PAID' ? 'badge-completed' : status === 'PARTIAL' ? 'badge-pending' : 'badge-rejected';
  return <span className={`badge ${cls}`}>{status}</span>;
}
