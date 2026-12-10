import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthController, sendSession } from './auth.controller';

const DEV = '0b6a1c2e-4f3d-4a5b-9c8d-7e6f5a4b3c2d';
const DAYS_400 = 400 * 24 * 3600 * 1000;

const response = () => ({ cookie: vi.fn(), clearCookie: vi.fn(), locals: {} as Record<string, unknown> });
const request = (cookie?: string) => ({ cookies: cookie === undefined ? {} : { __session: cookie }, ip: '1.2.3.4', headers: { 'user-agent': 'Safari' } });
const session = {
  accessToken: 'access-token',
  refreshToken: 'abc',
  refreshExpiresAt: new Date('2026-12-10T20:00:00Z'),
  expiresIn: 900,
  deviceId: DEV,
  user: { id: 'u1' },
};

describe('AuthController session cookie', () => {
  const authService = { refreshTokens: vi.fn(), logout: vi.fn(), completeTwoFactor: vi.fn() };
  const controller = new AuthController(authService as any);

  beforeEach(() => vi.clearAllMocks());

  it('keeps the device id in the cookie, for 400 days, and hands it to the audit trail', () => {
    const res = response();
    expect(sendSession(res as any, session as any)).toEqual({ accessToken: 'access-token', expiresIn: 900, user: { id: 'u1' } });
    expect(res.cookie).toHaveBeenCalledWith(
      '__session',
      `${DEV}.abc`,
      expect.objectContaining({ httpOnly: true, sameSite: 'strict', path: '/api/v1/auth', maxAge: DAYS_400 }),
    );
    expect(res.cookie.mock.calls[0][2]).not.toHaveProperty('expires');
    expect(res.locals.deviceId).toBe(DEV);
  });

  it('signs in on the device the cookie names', async () => {
    authService.completeTwoFactor.mockResolvedValue({ ...session, recoveryCodes: undefined });
    const res = response();
    await controller.twoFactor({ challengeToken: 'c', code: '123456' } as any, request(`${DEV}.`) as any, res as any);
    expect(authService.completeTwoFactor).toHaveBeenCalledWith('c', '123456', '1.2.3.4', 'Safari', DEV);
    expect(res.cookie).toHaveBeenCalledWith('__session', `${DEV}.abc`, expect.any(Object));
  });

  it('refreshes a session whose cookie predates the device id', async () => {
    authService.refreshTokens.mockResolvedValue({ ...session, deviceId: 'new-dev', refreshToken: 'def' });
    const res = response();
    await expect(controller.refresh(request('abc') as any, res as any)).resolves.toEqual({ accessToken: 'access-token', expiresIn: 900 });
    expect(authService.refreshTokens).toHaveBeenCalledWith('abc', '1.2.3.4', 'Safari');
    expect(res.cookie).toHaveBeenCalledWith('__session', 'new-dev.def', expect.any(Object));
  });

  it('reads the refresh token out of the new cookie', async () => {
    authService.refreshTokens.mockResolvedValue(session);
    await controller.refresh(request(`${DEV}.abc`) as any, response() as any);
    expect(authService.refreshTokens).toHaveBeenCalledWith('abc', '1.2.3.4', 'Safari');
  });

  it('keeps the device id at sign-out, without the refresh token', async () => {
    const res = response();
    await controller.logout(request(`${DEV}.abc`) as any, res as any);
    expect(authService.logout).toHaveBeenCalledWith('abc');
    expect(res.cookie).toHaveBeenCalledWith('__session', `${DEV}.`, expect.objectContaining({ httpOnly: true, maxAge: DAYS_400 }));
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('clears an old cookie at sign-out, as before', async () => {
    const res = response();
    await controller.logout(request('abc') as any, res as any);
    expect(authService.logout).toHaveBeenCalledWith('abc');
    expect(res.clearCookie).toHaveBeenCalledWith('__session', expect.objectContaining({ path: '/api/v1/auth' }));
    expect(res.cookie).not.toHaveBeenCalled();
  });
});
