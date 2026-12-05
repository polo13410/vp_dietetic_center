import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { MeDto } from '@vp/types';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../lib/api';

import { useTableFilters } from './useTableFilters';
import { useTableSort } from './useTableSort';

vi.mock('../lib/api', () => ({ default: { get: vi.fn(), patch: vi.fn() } }));

const me = (tables: MeDto['ui']['tables'] = {}): MeDto => ({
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
  ui: { tables, layouts: { dashboard: ['x'] } },
});

const byDate = { key: 'startAt', dir: 'asc' } as const;

function setup(profile?: MeDto) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (profile) queryClient.setQueryData(['me'], profile);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useTableSort('appointments', byDate), { wrapper });
  return { ...hook, queryClient };
}

describe('useTableSort', () => {
  beforeEach(() => {
    vi.mocked(api.patch).mockReset();
  });

  it('uses the default order until she sorts', () => {
    const { result } = setup(me());
    expect(result.current.sort).toEqual(byDate);
    expect(result.current.ready).toBe(true);
  });

  it('uses the sort saved on her account', () => {
    const { result } = setup(me({ appointments: { key: 'status', dir: 'desc' } }));
    expect(result.current.sort).toEqual({ key: 'status', dir: 'desc' });
  });

  it('ignores a saved sort that is no longer a column of the table', () => {
    const { result } = setup(me({ appointments: { key: 'reason', dir: 'asc' } as never }));
    expect(result.current.sort).toEqual(byDate);
  });

  it('shows the new order at once, saves it, and keeps what her account answers', async () => {
    let answer!: (value: unknown) => void;
    vi.mocked(api.patch).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result, queryClient } = setup(me());

    act(() => result.current.toggle('patient'));
    await waitFor(() => expect(result.current.sort).toEqual({ key: 'patient', dir: 'asc' }));
    expect(api.patch).toHaveBeenCalledWith('/me/preferences/table-sort', {
      tableId: 'appointments',
      key: 'patient',
      dir: 'asc',
    });
    // The other keys of her preferences are kept
    expect(queryClient.getQueryData<MeDto>(['me'])?.ui.layouts).toEqual({ dashboard: ['x'] });

    // The account wins: another device saved another sort in between
    await act(async () => answer({ data: me({ appointments: { key: 'duration', dir: 'asc' } }) }));
    await waitFor(() => expect(result.current.sort).toEqual({ key: 'duration', dir: 'asc' }));
  });

  it('goes back to the default order with « none »', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: me() });
    const { result } = setup(me({ appointments: { key: 'patient', dir: 'desc' } }));
    act(() => result.current.toggle('patient'));
    await waitFor(() => expect(result.current.sort).toEqual(byDate));
    expect(api.patch).toHaveBeenCalledWith('/me/preferences/table-sort', {
      tableId: 'appointments',
      key: 'startAt',
      dir: 'none',
    });
  });

  it('brings back the saved sort when saving fails', async () => {
    vi.mocked(api.patch).mockImplementation(async () => {
      throw new Error('offline');
    });
    const { result, queryClient } = setup(me());
    act(() => result.current.toggle('patient'));
    await waitFor(() => expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe('error'));
    expect(queryClient.getQueryState(['me'])?.isInvalidated).toBe(true);
  });

  it('keeps the sort for the page when her profile is not known', () => {
    const { result } = setup();
    act(() => result.current.toggle('duration'));
    expect(result.current.sort).toEqual({ key: 'duration', dir: 'asc' });
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('useTableFilters', () => {
  it('sets, counts, removes an emptied filter and resets them all', () => {
    const { result } = renderHook(() => useTableFilters<'name' | 'status'>());
    act(() => result.current.setFilter('name', { type: 'text', value: 'dup' }));
    act(() => result.current.setFilter('status', { type: 'enum', values: ['CASH'] }));
    expect(result.current.activeCount).toBe(2);
    act(() => result.current.setFilter('name', { type: 'text', value: '' }));
    expect(result.current.filters).toEqual({ status: { type: 'enum', values: ['CASH'] } });
    act(() => result.current.reset());
    expect(result.current.activeCount).toBe(0);
  });
});
