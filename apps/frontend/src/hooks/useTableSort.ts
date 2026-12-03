import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type MeDto, type TableId, type TableSort, validTableSort } from '@vp/types';
import { useCallback, useState } from 'react';

import api from '../lib/api';
import { nextSort } from '../lib/table';

import { useMe } from './useMe';

const ME = ['me'] as const;
const SAVING = ['me', 'table-sort'] as const;

/** Her profile with one table's sort changed (null: back to the default order). */
function withSort(me: MeDto, tableId: TableId, sort: TableSort | null): MeDto {
  const tables = { ...(me.ui?.tables ?? {}) } as Record<string, TableSort>;
  if (sort) tables[tableId] = sort;
  else delete tables[tableId];
  return { ...me, ui: { ...me.ui, tables } };
}

/**
 * The sort of a table, saved on her account: she finds it again after a reload, on another
 * device or at her next sign-in. A click shows the new order at once, then saves it; the
 * account's value wins in the end (a failed save brings back the saved one).
 */
export function useTableSort<T extends TableId>(tableId: T, defaultSort: TableSort<T>) {
  const queryClient = useQueryClient();
  const { data: me, isLoading } = useMe();
  // Before her profile is known (or without one, in tests), the sort lives here
  const [local, setLocal] = useState<TableSort<T> | null>(null);

  const saved = me ? validTableSort(tableId, me.ui?.tables?.[tableId]) : local;
  const sort: TableSort<T> = saved ?? defaultSort;

  const save = useMutation({
    mutationKey: SAVING,
    mutationFn: async (next: TableSort<T> | null) =>
      (
        await api.patch<MeDto>('/me/preferences/table-sort', {
          tableId,
          key: next?.key ?? defaultSort.key,
          dir: next?.dir ?? 'none',
        })
      ).data,
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: ME, exact: true });
      queryClient.setQueryData<MeDto>(ME, (current) => (current ? withSort(current, tableId, next) : current));
    },
    onSuccess: (fresh) => {
      // A later click is still being saved: its answer will be the right one
      if (queryClient.isMutating({ mutationKey: SAVING }) <= 1) queryClient.setQueryData(ME, fresh);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ME, exact: true }),
  });

  const setSort = useCallback(
    (next: TableSort<T> | null) => {
      if (me) save.mutate(next);
      else setLocal(next);
    },
    [me, save],
  );

  const toggle = useCallback(
    (key: TableSort<T>['key']) => setSort(nextSort(sort, defaultSort, key)),
    [sort, defaultSort, setSort],
  );

  return {
    sort,
    toggle,
    setSort,
    /** Her saved sort is known: a paginated list can be fetched in its order */
    ready: !isLoading,
  };
}
