import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '../stores/authStore';

import { api } from './api';

/** Every call the API received: its URL and the access token it carried. */
let calls: { url: string; token: string | undefined }[];
let refreshOk: boolean;
/** Refreshes refused before `refreshOk` applies (a cookie another tab just renewed). */
let refusedRefreshes: number;

const reply = (config: InternalAxiosRequestConfig, status: number, data: unknown = {}): AxiosResponse => ({
  data,
  status,
  statusText: String(status),
  headers: {},
  config,
});

/** A fake server: the access token « fresh » is valid, anything else is expired (401). */
const adapter = async (config: InternalAxiosRequestConfig) => {
  const url = config.url ?? '';
  calls.push({ url, token: config.headers.Authorization as string | undefined });
  if (url === '/auth/refresh') {
    if (refreshOk && refusedRefreshes-- <= 0) return reply(config, 200, { accessToken: 'fresh' });
    // As axios rejects it: with its request, so the interceptor sees a 401 on /auth/refresh
    throw new AxiosError('Session expirée', 'ERR_BAD_REQUEST', config, null, reply(config, 401));
  }
  // A wrong 2FA code on an acknowledgement: refused whatever the token
  if (url === '/audit-logs/signals/ack' && String(config.data).includes('000000')) {
    throw new AxiosError('Code', 'ERR_BAD_REQUEST', config, null, reply(config, 401, { message: 'Code incorrect.' }));
  }
  if (config.headers.Authorization === 'Bearer fresh') return reply(config, 200, { url });
  // As Nest answers an expired token
  throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, null, reply(config, 401, { message: 'Unauthorized', statusCode: 401 }));
};

describe('api: renewing an expired access token', () => {
  const logout = vi.fn();
  const original = api.defaults.adapter;

  beforeEach(() => {
    calls = [];
    refusedRefreshes = 0;
    logout.mockReset();
    api.defaults.adapter = adapter;
    useAuthStore.setState({ accessToken: 'expired', logout });
  });

  afterEach(() => {
    api.defaults.adapter = original;
  });

  it('refreshes once for requests that fail together, then replays each with the new token', async () => {
    refreshOk = true;

    const [a, b] = await Promise.all([api.get('/patients'), api.get('/appointments')]);

    expect(a.data).toEqual({ url: '/patients' });
    expect(b.data).toEqual({ url: '/appointments' });
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1);
    expect(calls.filter((c) => c.token === 'Bearer fresh').map((c) => c.url).sort()).toEqual([
      '/appointments',
      '/patients',
    ]);
    expect(useAuthStore.getState().accessToken).toBe('fresh');
    expect(logout).not.toHaveBeenCalled();
  });

  it('stays signed in when another tab renewed the session with the same cookie', async () => {
    refreshOk = true;
    refusedRefreshes = 1;

    await expect(api.get('/patients')).resolves.toMatchObject({ data: { url: '/patients' } });
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(2);
    expect(logout).not.toHaveBeenCalled();
  });

  it('signs out and rejects every waiting request when the session is over', async () => {
    refreshOk = false;

    const results = await Promise.allSettled([api.get('/patients'), api.get('/appointments')]);

    // Rejected with the refused refresh itself, not a crash of the interceptor
    for (const result of results) {
      expect(result.status).toBe('rejected');
      expect((result as PromiseRejectedResult).reason).toBeInstanceOf(AxiosError);
      expect((result as PromiseRejectedResult).reason.response?.status).toBe(401);
      expect((result as PromiseRejectedResult).reason.config?.url).toBe('/auth/refresh');
    }
    // Tried twice before giving up
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(2);
    expect(logout).toHaveBeenCalledTimes(1);

    // The next expiry refreshes again: nothing stays stuck waiting
    refreshOk = true;
    useAuthStore.setState({ accessToken: 'expired' });
    await expect(api.get('/patients')).resolves.toMatchObject({ data: { url: '/patients' } });
  });

  it('does not refresh nor replay a refused 2FA code on a signal acknowledgement', async () => {
    refreshOk = true;

    await expect(api.post('/audit-logs/signals/ack', { key: 'k', code: '000000' })).rejects.toMatchObject({
      response: { status: 401, data: { message: 'Code incorrect.' } },
    });
    // Replaying it would log a second wrong code
    expect(calls.map((c) => c.url)).toEqual(['/audit-logs/signals/ack']);
    expect(logout).not.toHaveBeenCalled();
  });

  it('still renews an expired token on a signal acknowledgement, then replays it', async () => {
    refreshOk = true;

    await expect(api.post('/audit-logs/signals/ack', { key: 'k', code: '123456' })).resolves.toMatchObject({
      data: { url: '/audit-logs/signals/ack' },
    });
    expect(calls.map((c) => c.url)).toEqual(['/audit-logs/signals/ack', '/auth/refresh', '/audit-logs/signals/ack']);
  });
});
