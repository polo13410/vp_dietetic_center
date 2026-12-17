import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { LayoutBlock, MeDto } from '@vp/types';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../lib/api';

import { LAYOUT_SAVE_DELAY, useLayout } from './useLayout';

vi.mock('../lib/api', () => ({ default: { get: vi.fn(), patch: vi.fn() } }));

const me = (layouts: MeDto['ui']['layouts'] = {}): MeDto => ({
  id: 'u1',
  email: 'valerie@example.fr',
  firstName: 'Valérie',
  lastName: 'Pera',
  phone: null,
  role: 'PRATICIENNE' as MeDto['role'],
  theme: 'SYSTEM',
  twoFactorEnabledAt: null,
  recoveryCodesLeft: 10,
  currency: 'EUR',
  ui: { tables: { audit: { key: 'user', dir: 'asc' } }, layouts },
});

const plain = (blocks: LayoutBlock[]) => blocks.map(({ id, size, hidden }) => ({ id, size, hidden }));
const moved = (blocks: LayoutBlock[]) => [blocks[blocks.length - 1], ...blocks.slice(0, -1)];

function setup(profile?: MeDto) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (profile) queryClient.setQueryData(['me'], profile);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useLayout('mesures'), { wrapper });
  return { ...hook, queryClient };
}

describe('useLayout', () => {
  beforeEach(() => {
    vi.mocked(api.patch).mockReset();
  });

  it('uses the default layout until she changes it', () => {
    const { result } = setup(me());
    expect(result.current.blocks.map((b) => b.id)).toEqual(['weight', 'bmi', 'corpulence', 'height', 'extras', 'timeline']);
  });

  it('uses the layout saved on her account', () => {
    const { result } = setup(me({ mesures: { blocks: [{ id: 'timeline', size: 'M', hidden: false }] } }));
    expect(result.current.blocks[5]).toMatchObject({ id: 'timeline', size: 'M' });
  });

  it('shows a change at once, saves the changes made in a row together, and keeps what her account answers', async () => {
    let answer!: (value: unknown) => void;
    vi.mocked(api.patch).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result, queryClient } = setup(me());

    const first = moved(result.current.blocks);
    act(() => result.current.setBlocks(first));
    await waitFor(() => expect(result.current.blocks[0].id).toBe('timeline'));
    const second = result.current.blocks.map((b) => (b.id === 'weight' ? { ...b, hidden: true } : b));
    act(() => result.current.setBlocks(second));
    await waitFor(() => expect(result.current.blocks[1]).toMatchObject({ id: 'weight', hidden: true }));
    expect(api.patch).not.toHaveBeenCalled();
    // Her sorts are kept
    expect(queryClient.getQueryData<MeDto>(['me'])?.ui.tables).toEqual({ audit: { key: 'user', dir: 'asc' } });

    await waitFor(() => expect(api.patch).toHaveBeenCalled(), { timeout: LAYOUT_SAVE_DELAY * 3 });
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/me/preferences/layout', { tab: 'mesures', blocks: plain(second) });

    // The account wins: another device saved another layout in between
    await act(async () => answer({ data: me({ mesures: { blocks: [{ id: 'extras', size: 'M', hidden: false }] } }) }));
    await waitFor(() => expect(result.current.blocks[4]).toMatchObject({ id: 'extras', size: 'M' }));
  });

  it('goes back to the default layout with « Réinitialiser » (null)', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: me() });
    const { result } = setup(me({ mesures: { blocks: [{ id: 'timeline', size: 'M', hidden: false }] } }));
    act(() => result.current.reset());
    await waitFor(() => expect(result.current.blocks[5]).toMatchObject({ id: 'timeline', size: 'full' }));
    act(() => result.current.flush());
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.patch).toHaveBeenCalledWith('/me/preferences/layout', { tab: 'mesures', blocks: null });
  });

  it('saves the last change when the page is left', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: me() });
    const { result, unmount } = setup(me());
    act(() => result.current.setBlocks(moved(result.current.blocks)));
    unmount();
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
  });

  it('brings back the saved layout when saving fails', async () => {
    vi.mocked(api.patch).mockRejectedValue(new Error('offline'));
    const { result, queryClient } = setup(me());
    act(() => result.current.setBlocks(moved(result.current.blocks)));
    act(() => result.current.flush());
    await waitFor(() => expect(queryClient.getQueryState(['me'])?.isInvalidated).toBe(true));
  });

  it('keeps the layout for the page when her profile is not known', async () => {
    const { result } = setup();
    act(() => result.current.setBlocks(moved(result.current.blocks)));
    expect(result.current.blocks[0].id).toBe('timeline');
    act(() => result.current.flush());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.patch).not.toHaveBeenCalled();
  });
});
