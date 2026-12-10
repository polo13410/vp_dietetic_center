import { UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  const findById = vi.fn();
  const strategy = new JwtStrategy({ getOrThrow: () => 'test-jwt-secret' } as any, { findById } as any);
  const iat = Math.floor(new Date('2026-12-10T10:00:00Z').getTime() / 1000);
  const user = { id: 'u1', isActive: true, sessionsRevokedAt: null as Date | null };

  beforeEach(() => vi.clearAllMocks());

  it('gives the user and the device of the token', async () => {
    findById.mockResolvedValue(user);
    await expect(strategy.validate({ sub: 'u1', iat, did: 'dev-1' })).resolves.toMatchObject({ id: 'u1', deviceId: 'dev-1' });
  });

  it('keeps a token issued before the device id existed', async () => {
    findById.mockResolvedValue(user);
    const result = await strategy.validate({ sub: 'u1', iat });
    expect(result.id).toBe('u1');
    expect(result.deviceId).toBeUndefined();
  });

  it('refuses a token issued before her sessions were cut, not one issued after', async () => {
    findById.mockResolvedValue({ ...user, sessionsRevokedAt: new Date('2026-12-10T10:00:01.500Z') });
    await expect(strategy.validate({ sub: 'u1', iat, did: 'dev-1' })).rejects.toThrow(UnauthorizedException);
    await expect(strategy.validate({ sub: 'u1', iat: iat + 1, did: 'dev-1' })).resolves.toMatchObject({ id: 'u1' });
  });

  it('refuses an unknown or deactivated account', async () => {
    findById.mockResolvedValue(null);
    await expect(strategy.validate({ sub: 'u1', iat })).rejects.toThrow(UnauthorizedException);
    findById.mockResolvedValue({ ...user, isActive: false });
    await expect(strategy.validate({ sub: 'u1', iat })).rejects.toThrow(UnauthorizedException);
  });
});
