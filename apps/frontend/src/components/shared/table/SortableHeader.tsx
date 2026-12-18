import type { SortDir } from '@vp/types';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../../../lib/utils';

import { headCell } from './rhythm';

const SORTED: Record<SortDir, 'ascending' | 'descending'> = { asc: 'ascending', desc: 'descending' };

/**
 * A column header that sorts the table: a button (44 px high) with the column's name and an arrow
 * for the direction, and the column's filter beside it. The header tells screen readers how the
 * table is sorted (aria-sort). A click goes ascending, descending, then back to the default order.
 */
export function SortableHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  filter,
  align = 'left',
  className,
}: {
  label: string;
  sortKey: K;
  sort: { key: K; dir: SortDir };
  onSort: (key: K) => void;
  /** The column's filter (ColumnFilter) */
  filter?: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}) {
  const active = sort.key === sortKey;
  const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={active ? SORTED[sort.dir] : 'none'}
      className={cn(headCell, className)}
    >
      <div className={cn('flex items-center gap-1', align === 'right' && 'justify-end')}>
        <button
          type="button"
          onClick={() => onSort(sortKey)}
          className={cn(
            '-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg pl-2 pr-1 text-sm font-medium transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            active && 'text-foreground',
          )}
        >
          {label}
          <Icon className={cn('size-4 shrink-0', !active && 'opacity-50')} aria-hidden />
        </button>
        {filter}
      </div>
    </th>
  );
}
