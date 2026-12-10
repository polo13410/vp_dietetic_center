import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  isDefaultLayout,
  type LayoutBlock,
  type LayoutTab,
  type MeDto,
  mergeLayout,
  type ResolvedLayoutBlock,
} from '@vp/types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import api from '../lib/api';

import { useMe } from './useMe';

const ME = ['me'] as const;
const SAVING = ['me', 'layout'] as const;
/** Changes made in a row (a block dragged, then resized) are saved together */
export const LAYOUT_SAVE_DELAY = 600;

/** Her profile with one tab's layout changed (null: back to the default one). */
function withLayout(me: MeDto, tab: LayoutTab, blocks: LayoutBlock[] | null): MeDto {
  const layouts = { ...(me.ui?.layouts ?? {}) } as NonNullable<MeDto['ui']['layouts']>;
  if (blocks) layouts[tab] = { blocks };
  else delete layouts[tab];
  return { ...me, ui: { ...me.ui, layouts } };
}

/**
 * The layout of a tab of the patient's file, saved on her account: the same for every patient,
 * found again on another device. A change shows at once and is saved shortly after (several
 * changes in a row in one request); the account's value wins in the end (a failed save brings
 * back the saved one). Only block ids, widths and visibility are saved, nothing about a patient.
 */
export function useLayout(tab: LayoutTab) {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  // Without her profile (in tests, before it is known) the layout lives here
  const [local, setLocal] = useState<LayoutBlock[] | null>(null);
  const saved = me ? me.ui?.layouts?.[tab] : null;
  const blocks = useMemo(() => mergeLayout(tab, saved ?? (local && { blocks: local })), [tab, saved, local]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ blocks: LayoutBlock[] | null } | null>(null);

  const save = useMutation({
    mutationKey: SAVING,
    mutationFn: async (next: LayoutBlock[] | null) =>
      (await api.patch<MeDto>('/me/preferences/layout', { tab, blocks: next })).data,
    onSuccess: (fresh) => {
      // A later change is waiting or being saved: its answer will be the right one
      if (!timer.current && queryClient.isMutating({ mutationKey: SAVING }) <= 1) queryClient.setQueryData(ME, fresh);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ME, exact: true }),
  });

  const mutate = useRef(save.mutate);
  useEffect(() => {
    mutate.current = save.mutate;
  });

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    pending.current = null;
    if (next) mutate.current(next.blocks);
  }, []);

  // Leaving the page does not lose the last change
  useEffect(() => flush, [flush]);

  const setBlocks = useCallback(
    (next: readonly LayoutBlock[]) => {
      const value = isDefaultLayout(tab, next) ? null : next.map(({ id, size, hidden, chart }) => ({ id, size, hidden, ...(chart && { chart }) }));
      if (!me) {
        setLocal(value);
        return;
      }
      void queryClient.cancelQueries({ queryKey: ME, exact: true });
      queryClient.setQueryData<MeDto>(ME, (current) => (current ? withLayout(current, tab, value) : current));
      pending.current = { blocks: value };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, LAYOUT_SAVE_DELAY);
    },
    [me, tab, queryClient, flush],
  );

  const reset = useCallback(() => setBlocks(mergeLayout(tab, null)), [setBlocks, tab]);

  return { blocks: blocks as ResolvedLayoutBlock[], setBlocks, reset, flush };
}
