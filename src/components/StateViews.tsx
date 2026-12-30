import { AlertCircle, BookOpen, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { MaterialSummary } from '../shared/types';

export function LoadingBlock({ message = 'Loading...' }: { message?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="glass-panel flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-16 text-center"
    >
      <Loader2 className="h-6 w-6 animate-spin text-[#2b3cff]" />
      <p className="text-sm text-[#545773]">{message}</p>
    </div>
  );
}

export function ErrorNotice({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-xl border border-[#ff6a2b]/40 bg-[#ff6a2b]/8 px-4 py-3 text-sm text-[#0e1030]"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff6a2b]" />
        <p className="leading-relaxed">{message}</p>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 text-xs font-semibold text-[#ff6a2b] underline underline-offset-2 hover:text-[#0e1030]"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-[#0e1030]/14 text-[#2b3cff]">
        {icon ?? <BookOpen className="h-5 w-5" />}
      </div>
      <h3 className="font-display text-lg font-semibold text-[#0e1030]">{title}</h3>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-[#545773]">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function MaterialSelector({
  materials,
  selectedId,
  onChange,
  label = 'Study material',
  disabled = false,
}: {
  materials: MaterialSummary[];
  selectedId: string;
  onChange: (id: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className="text-xs font-medium text-[#545773]">{label}</span>
      <select
        value={selectedId}
        disabled={disabled || materials.length === 0}
        onChange={(e) => onChange(e.target.value)}
        className="glass-input h-11 w-full rounded-xl px-3.5 text-sm font-medium text-[#0e1030]"
      >
        {materials.length === 0 ? (
          <option value="">No materials uploaded yet</option>
        ) : (
          materials.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title} ({m.wordCount.toLocaleString()} words)
            </option>
          ))
        )}
      </select>
    </label>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
