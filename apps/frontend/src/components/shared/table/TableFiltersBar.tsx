import { FilterX } from 'lucide-react';

import { cn } from '../../../lib/utils';
import { Button } from '../../ui/button';

/**
 * Above a filtered table: how many column filters are on, and « Réinitialiser les filtres » to
 * see the whole list again. Nothing while no filter is on.
 */
export function TableFiltersBar({
  activeCount,
  onReset,
  shown,
  className,
}: {
  activeCount: number;
  onReset: () => void;
  /** Rows left by the filters, when known */
  shown?: number;
  className?: string;
}) {
  if (activeCount === 0) return null;
  return (
    <div
      role="status"
      className={cn('flex flex-wrap items-center gap-3 border-b bg-accent/40 px-5 py-2 text-base', className)}
    >
      <p className="text-muted-foreground">
        {activeCount} filtre{activeCount > 1 ? 's' : ''} actif{activeCount > 1 ? 's' : ''}
        {shown !== undefined && ` · ${shown} ligne${shown > 1 ? 's' : ''}`}
      </p>
      <Button variant="outline" size="sm" className="ml-auto" onClick={onReset}>
        <FilterX aria-hidden /> Réinitialiser les filtres
      </Button>
    </div>
  );
}
