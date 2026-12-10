import { X } from 'lucide-react';

import { cn } from '../../lib/utils';

/** A filter in force on the dashboard: what it is, its value, and a cross to remove it. */
export function FilterChip({
  label,
  value,
  mono,
  onRemove,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onRemove: () => void;
}) {
  return (
    <li className="flex h-9 items-center gap-2 rounded-lg border bg-card pl-3 pr-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn('font-medium', mono && 'font-mono text-xs')}>{value}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Retirer le filtre ${label.toLowerCase()} ${value}`}
        className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
}
