import type { TableId, TableSort, TableSortKey } from '@vp/types';

import { applyTableView, type ClientColumn } from '../lib/table';

import { useTableFilters } from './useTableFilters';
import { useTableSort } from './useTableSort';

/**
 * A fully loaded list (a few hundred rows at most), sorted and filtered here: its sort is saved
 * on her account, its filters live with the page. Gives the rows to show and what the headers need.
 */
export function useClientTable<T extends TableId, Row>(
  tableId: T,
  defaultSort: TableSort<T>,
  rows: readonly Row[],
  columns: Partial<Record<TableSortKey<T>, ClientColumn<Row>>>,
) {
  const { sort, toggle } = useTableSort(tableId, defaultSort);
  const { filters, setFilter, reset, activeCount } = useTableFilters<TableSortKey<T>>();
  const shown = applyTableView<Row, TableSortKey<T>>(rows, columns, sort, filters);
  return { rows: shown, sort, toggle, filters, setFilter, reset, activeCount };
}
