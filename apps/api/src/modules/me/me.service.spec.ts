import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { MeService } from './me.service';

const user = {
  id: 'user-1',
  email: 'michelle@example.fr',
  firstName: 'Valérie',
  lastName: 'Dupont',
  phone: null,
  role: 'PRATICIENNE',
  twoFactorEnabledAt: null,
  twoFactorRecoveryCodes: ['h1', 'h2'],
  preferences: null,
};

describe('MeService', () => {
  let service: MeService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new MeService(mockPrisma as any);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue(user);
  });

  it('gives her profile, with the theme by default', async () => {
    const profile = await service.getProfile('user-1');
    expect(profile).toEqual({
      id: 'user-1',
      email: 'michelle@example.fr',
      firstName: 'Valérie',
      lastName: 'Dupont',
      phone: null,
      role: 'PRATICIENNE',
      twoFactorEnabledAt: null,
      theme: 'SYSTEM',
      recoveryCodesLeft: 2,
      ui: { tables: {} },
    });
  });

  it('gives the stored theme', async () => {
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, preferences: { theme: 'DARK' } });
    const profile = await service.getProfile('user-1');
    expect(profile).toMatchObject({ theme: 'DARK' });
  });

  describe('table sorts', () => {
    const stored = (ui: unknown) =>
      mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, preferences: { theme: 'SYSTEM', ui } });

    it('gives the saved sorts that are still valid, and the other keys as they are', async () => {
      stored({
        tables: {
          patients: { key: 'age', dir: 'desc' },
          audit: { key: 'metadata', dir: 'asc' },
          gone: { key: 'x', dir: 'asc' },
          users: { key: 'name', dir: 'sideways' },
        },
        layouts: { dashboard: ['a'] },
      });
      const { ui } = await service.getProfile('user-1');
      expect(ui).toEqual({ tables: { patients: { key: 'age', dir: 'desc' } }, layouts: { dashboard: ['a'] } });
    });

    it('reads a damaged value as no preference', async () => {
      stored(['not', 'an', 'object']);
      expect((await service.getProfile('user-1')).ui).toEqual({ tables: {} });
      stored({ tables: 'nope' });
      expect((await service.getProfile('user-1')).ui).toEqual({ tables: {} });
    });

    it('merges one table’s sort with the others and keeps unknown keys', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue({
        ui: { tables: { audit: { key: 'user', dir: 'asc' } }, layouts: { dashboard: ['a'] } },
      });
      await service.updateTableSort('user-1', { tableId: 'patients', key: 'age', dir: 'desc' });
      const ui = {
        tables: { audit: { key: 'user', dir: 'asc' }, patients: { key: 'age', dir: 'desc' } },
        layouts: { dashboard: ['a'] },
      };
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        create: { userId: 'user-1', ui },
        update: { ui },
      });
    });

    it('creates her preferences on the first sort', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue(null);
      await service.updateTableSort('user-1', { tableId: 'users', key: 'role', dir: 'asc' });
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ create: { userId: 'user-1', ui: { tables: { users: { key: 'role', dir: 'asc' } } } } }),
      );
    });

    it('forgets the sort with « none » (back to the default order)', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue({
        ui: { tables: { audit: { key: 'user', dir: 'asc' }, users: { key: 'role', dir: 'asc' } } },
      });
      await service.updateTableSort('user-1', { tableId: 'audit', key: 'user', dir: 'none' });
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { ui: { tables: { users: { key: 'role', dir: 'asc' } } } } }),
      );
    });

    it('refuses a column the table does not list', async () => {
      await expect(
        service.updateTableSort('user-1', { tableId: 'patients', key: 'deletedAt', dir: 'asc' }),
      ).rejects.toThrow('Cette colonne ne peut pas être triée.');
      await expect(
        service.updateTableSort('user-1', { tableId: 'patients', key: 'startAt', dir: 'asc' }),
      ).rejects.toThrow();
      expect(mockPrisma.userPreferences.upsert).not.toHaveBeenCalled();
    });

    it('refuses to grow her preferences past their bound', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue({ ui: { layouts: { big: 'x'.repeat(70 * 1024) } } });
      await expect(
        service.updateTableSort('user-1', { tableId: 'users', key: 'role', dir: 'asc' }),
      ).rejects.toThrow('trop volumineuses');
      expect(mockPrisma.userPreferences.upsert).not.toHaveBeenCalled();
    });
  });

  it('saves the name and phone on the user, the theme in her preferences', async () => {
    await service.updateProfile('user-1', { firstName: 'Val', phone: '06 12 34 56 78', theme: 'DARK' });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { firstName: 'Val', phone: '06 12 34 56 78' },
    });
    expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      create: { userId: 'user-1', theme: 'DARK' },
      update: { theme: 'DARK' },
    });
  });

  it('changing only the theme leaves the user row alone', async () => {
    await service.updateProfile('user-1', { theme: 'LIGHT' });
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
    expect(mockPrisma.userPreferences.upsert).toHaveBeenCalled();
  });

  it('returns an empty activity when nothing is filled in yet', async () => {
    mockPrisma.practitionerProfile.findUnique.mockResolvedValue(null);
    expect(await service.getActivity('user-1')).toEqual({
      practiceName: null,
      siret: null,
      adeliRpps: null,
      vatMention: null,
      invoiceFooter: null,
    });
  });

  it('saves the activity of the signed-in practitioner only, and returns its fields', async () => {
    mockPrisma.practitionerProfile.findUnique.mockResolvedValue({
      id: 'p1',
      userId: 'user-1',
      siret: '91234567800011',
      createdAt: new Date(),
    });
    const practice = await service.updateActivity('user-1', { siret: '91234567800011' });
    expect(mockPrisma.practitionerProfile.upsert).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      create: { userId: 'user-1', siret: '91234567800011' },
      update: { siret: '91234567800011' },
    });
    expect(practice.siret).toBe('91234567800011');
    expect(practice).not.toHaveProperty('userId');
  });
});
