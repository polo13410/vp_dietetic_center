import { useCallback, useEffect, useMemo, useState } from 'react';

import { type FilterValue, type Filters, isActiveFilter } from '../lib/table';

/**
 * The column filters of a table, for this page only: they are not saved (a reload or another
 * visit shows the list as it opens). An emptied filter is removed. `initial`: the filters the
 * list opens with (the agenda's list starts today), which « Réinitialiser » brings back.
 */
export function useTableFilters<K extends string = string>(initial?: Filters<K>) {
  const [start] = useState<Filters<K>>(() => initial ?? {});
  const [filters, setFilters] = useState<Filters<K>>(start);

  const setFilter = useCallback((key: K, value: FilterValue | undefined) => {
    setFilters((prev) => {
      const next = { ...prev };
      if (isActiveFilter(value)) next[key] = value;
      else delete next[key];
      return next;
    });
  }, []);

  const reset = useCallback(() => setFilters(start), [start]);
  const activeCount = Object.values(filters).filter((f) => isActiveFilter(f as FilterValue | undefined)).length;
  /** The filters differ from those the list opened with */
  const changed = JSON.stringify(filters) !== JSON.stringify(start);

  return { filters, setFilter, reset, activeCount, changed };
}

/** The value once it has stopped changing for `delay` ms (typing in a filter of a paginated list). */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  // Compare by content: a new object with the same filters does not restart the wait
  const key = useMemo(() => JSON.stringify(value), [value]);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [key, delay]);
  return debounced;
}
