import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { UsersService } from './users.service';

describe('UsersService default formulas and practice', () => {
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(mockPrisma as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.formula.count.mockResolvedValue(0);
    mockPrisma.practice.count.mockResolvedValue(0);
  });

  const dto = { email: 'new@example.fr', firstName: 'Anne', lastName: 'Roy' };

  it('gives a new practitioner the formulas « Bilan » (1 h) and « Suivi » (45 min) without a price, and a practice', async () => {
    mockPrisma.user.create.mockResolvedValue({ id: 'u2', role: 'PRATICIENNE' });
    await service.create({ ...dto, role: 'PRATICIENNE' as any });
    expect(mockPrisma.formula.createMany).toHaveBeenCalledWith({
      data: [
        { practitionerId: 'u2', label: 'Bilan', firstAppointment: true, durationMinutes: 60, position: 0 },
        { practitionerId: 'u2', label: 'Suivi', durationMinutes: 45, position: 1 },
      ],
    });
    expect(mockPrisma.practice.create).toHaveBeenCalledWith({
      data: { practitionerId: 'u2', name: 'Mon cabinet', isDefault: true },
    });
  });

  it('gives no formula to an assistant', async () => {
    mockPrisma.user.create.mockResolvedValue({ id: 'u3', role: 'ASSISTANTE' });
    await service.create(dto);
    expect(mockPrisma.formula.createMany).not.toHaveBeenCalled();
    expect(mockPrisma.practice.create).not.toHaveBeenCalled();
  });

  it('gives them to an account that becomes a practitioner, only then', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u3', role: 'ASSISTANTE' });
    mockPrisma.user.update.mockResolvedValue({ id: 'u3', role: 'PRATICIENNE' });
    await service.update('u3', { role: 'PRATICIENNE' as any }, 'admin');
    expect(mockPrisma.formula.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.practice.create).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u3', role: 'PRATICIENNE' });
    mockPrisma.user.update.mockResolvedValue({ id: 'u3', role: 'PRATICIENNE' });
    await service.update('u3', { firstName: 'Anne' }, 'admin');
    expect(mockPrisma.formula.createMany).not.toHaveBeenCalled();
  });
});

describe('UsersService two-step verification reset', () => {
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(mockPrisma as any);
  });

  it('clears her app and recovery codes and ends her sessions', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u2' });
    await service.resetTwoFactor('u2', 'admin');
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u2' },
      data: { twoFactorSecret: null, twoFactorEnabledAt: null, twoFactorLastStep: null, twoFactorRecoveryCodes: [] },
    });
    expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u2', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('never resets one’s own, nor an unknown account', async () => {
    await expect(service.resetTwoFactor('admin', 'admin')).rejects.toThrow(/propre/);
    mockPrisma.user.findUnique.mockResolvedValue(null);
    await expect(service.resetTwoFactor('u9', 'admin')).rejects.toThrow(/introuvable/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
});

describe('UsersService session cut-off', () => {
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(mockPrisma as any);
  });

  it('revokes her refresh tokens and cuts her access tokens now, also for oneself', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'admin' });
    await expect(service.revokeSessions('admin')).resolves.toEqual({ id: 'admin' });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'admin' },
      data: { sessionsRevokedAt: expect.any(Date) },
    });
    expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'admin', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('refuses an unknown account', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    await expect(service.revokeSessions('u9')).rejects.toThrow(/introuvable/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
});

describe('UsersService self-lockout', () => {
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(mockPrisma as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'admin', role: 'ADMIN' });
  });

  it('refuses to change one’s own role', async () => {
    await expect(service.update('admin', { role: 'PRATICIENNE' as any }, 'admin')).rejects.toThrow(/propre rôle/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('lets one change one’s own name, or send the same role', async () => {
    mockPrisma.user.update.mockResolvedValue({ id: 'admin', role: 'ADMIN' });
    await service.update('admin', { firstName: 'Lou', role: 'ADMIN' as any }, 'admin');
    expect(mockPrisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('refuses to deactivate one’s own account, not another one', async () => {
    await expect(service.remove('admin', 'admin')).rejects.toThrow(/propre compte/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u2' });
    mockPrisma.user.update.mockResolvedValue({ id: 'u2', isActive: false });
    await service.remove('u2', 'admin');
    expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { isActive: false } }));
  });
});

describe('UsersService e-mail change', () => {
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(mockPrisma as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u2', role: 'ASSISTANTE', email: 'old@example.fr' });
    mockPrisma.user.update.mockResolvedValue({ id: 'u2', role: 'ASSISTANTE' });
  });

  it('unbinds the Google account when the address changes, so the new one can sign in', async () => {
    await service.update('u2', { email: 'new@example.fr' }, 'admin');
    expect(mockPrisma.user.update.mock.calls[0][0].data).toEqual({ email: 'new@example.fr', googleId: null });
  });

  it('keeps it otherwise', async () => {
    await service.update('u2', { email: 'old@example.fr', firstName: 'Lou' }, 'admin');
    expect(mockPrisma.user.update.mock.calls[0][0].data).toEqual({ email: 'old@example.fr', firstName: 'Lou' });
  });
});
