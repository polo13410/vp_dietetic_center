import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { MeService } from './me.service';

const USER = { id: 'user-1', role: 'PRATICIENNE' as const };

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
      currency: 'EUR',
      ui: { tables: {}, layouts: {} },
    });
  });

  it('gives francs to a practitioner working in Switzerland', async () => {
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, practice: { country: 'CH' } });
    expect(await service.getProfile('user-1')).toMatchObject({ currency: 'CHF' });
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
      expect((await service.getProfile('user-1')).ui).toEqual({ tables: {}, layouts: {} });
      stored({ tables: 'nope' });
      expect((await service.getProfile('user-1')).ui).toEqual({ tables: {}, layouts: {} });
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

    it('saves a pinned chart the admin can draw, and refuses one she cannot', async () => {
      const ADMIN = { id: 'user-1', role: 'ADMIN' as const };
      const chart = { title: ' Accès par action ', source: 'audit', metric: 'accesses', x: 'day', breakdown: 'action', range: '30d' };
      mockPrisma.userPreferences.findUnique.mockResolvedValue(null);
      await service.updateLayout(ADMIN, { tab: 'audit', blocks: [{ id: 'chart:abc1', size: 'M', hidden: false, chart }] });
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: { userId: 'user-1', ui: { layouts: { audit: { blocks: [{ id: 'chart:abc1', size: 'M', hidden: false, chart: { ...chart, title: 'Accès par action' } }] } } } },
        }),
      );
      mockPrisma.userPreferences.upsert.mockClear();

      const refused = (who: typeof ADMIN | typeof USER, tab: 'audit' | 'mesures' | 'charts', patch: object, message: string) =>
        expect(
          service.updateLayout(who, { tab, blocks: [{ id: 'chart:abc1', size: 'M', hidden: false, chart: { ...chart, ...patch } }] }),
        ).rejects.toThrow(message);
      await refused(ADMIN, 'audit', { metric: 'nope' }, 'Mesure inconnue');
      await refused(ADMIN, 'audit', { breakdown: 'day' }, 'Répartition inconnue');
      await refused(ADMIN, 'audit', { range: '2026-02-30..2026-03-01' }, 'Période inconnue');
      await refused(ADMIN, 'audit', { source: 'nope' }, 'Bad Request');
      await refused(ADMIN, 'mesures', {}, 'ne prend pas de graphiques');
      // The audit trail is the admins'
      await refused(USER, 'audit', {}, 'réservé aux administrateurs');
      // Her own dashboard takes her sources, never the audit trail
      await refused(USER, 'charts', {}, 'réservé aux administrateurs');
      await refused(ADMIN, 'charts', { source: 'invoices', metric: 'invoices', breakdown: 'status' }, 'réservées à la praticienne');
      expect(mockPrisma.userPreferences.upsert).not.toHaveBeenCalled();
      const rdv = { title: 'Rendez-vous par statut', source: 'appointments', metric: 'appointments', x: 'status', range: 'month' };
      await service.updateLayout(USER, { tab: 'charts', blocks: [{ id: 'chart:r1', size: 'M', hidden: false, chart: rdv }] });
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledTimes(1);
      mockPrisma.userPreferences.upsert.mockClear();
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

  describe('patient file layouts', () => {
    const stored = (ui: unknown) =>
      mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, preferences: { theme: 'SYSTEM', ui } });
    const blocks = [
      { id: 'keyFigures', size: 'full' as const, hidden: false },
      { id: 'identity', size: 'M' as const, hidden: true },
    ];

    it('gives the saved layouts with only what is still valid, other keys as they are', async () => {
      stored({
        layouts: {
          recapitulatif: {
            blocks: [
              { id: 'keyFigures', size: 'full', hidden: false },
              { id: 'gone', size: 'M', hidden: false },
              { id: 'keyFigures', size: 'S', hidden: true },
              { id: 'allergies', size: 'M', hidden: true },
            ],
          },
          mesures: { blocks: 'nope' },
          dashboard: ['a'],
        },
      });
      const { ui } = await service.getProfile('user-1');
      expect(ui.layouts).toEqual({
        recapitulatif: {
          blocks: [
            { id: 'keyFigures', size: 'full', hidden: false },
            // The allergies are always shown, at a width they take
            { id: 'allergies', size: 'full', hidden: false },
          ],
        },
        dashboard: ['a'],
      });
    });

    it('saves one tab’s layout and keeps the sorts, the other tabs and unknown keys', async () => {
      const tables = { audit: { key: 'user', dir: 'asc' } };
      const mesures = { blocks: [{ id: 'timeline', size: 'full', hidden: false }] };
      mockPrisma.userPreferences.findUnique.mockResolvedValue({ ui: { tables, layouts: { mesures }, other: 1 } });
      await service.updateLayout(USER, { tab: 'recapitulatif', blocks });
      const ui = { tables, layouts: { mesures, recapitulatif: { blocks } }, other: 1 };
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        create: { userId: 'user-1', ui },
        update: { ui },
      });
    });

    it('stores only the id, width and visibility of each block', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue(null);
      await service.updateLayout(USER, {
        tab: 'mesures',
        blocks: [{ id: 'weight', size: 'M', hidden: false, note: 'Mme X' } as never],
      });
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: { userId: 'user-1', ui: { layouts: { mesures: { blocks: [{ id: 'weight', size: 'M', hidden: false }] } } } },
        }),
      );
    });

    it('goes back to the default layout with null', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue({
        ui: { tables: {}, layouts: { recapitulatif: { blocks }, dossier: { blocks: [] } } },
      });
      await service.updateLayout(USER, { tab: 'recapitulatif', blocks: null });
      expect(mockPrisma.userPreferences.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { ui: { tables: {}, layouts: { dossier: { blocks: [] } } } } }),
      );
    });

    it('refuses a block of another tab, twice the same, a width it does not take, hidden allergies', async () => {
      const refused = async (tab: 'recapitulatif' | 'dossier' | 'mesures', list: unknown[], message: string) =>
        expect(service.updateLayout(USER, { tab, blocks: list as never })).rejects.toThrow(message);
      await refused('recapitulatif', [{ id: 'timeline', size: 'full', hidden: false }], 'n’existe pas');
      await refused('recapitulatif', [{ id: '__proto__', size: 'full', hidden: false }], 'n’existe pas');
      await refused(
        'mesures',
        [
          { id: 'weight', size: 'full', hidden: false },
          { id: 'weight', size: 'M', hidden: false },
        ],
        'qu’une fois',
      );
      await refused('mesures', [{ id: 'weight', size: 'S', hidden: false }], 'largeur');
      await refused('recapitulatif', [{ id: 'allergies', size: 'full', hidden: true }], 'ne peut pas être masqué');
      await refused('dossier', [{ id: 'file:ALLERGIES', size: 'M', hidden: true }], 'ne peut pas être masqué');
      expect(mockPrisma.userPreferences.upsert).not.toHaveBeenCalled();
    });

    it('refuses to grow her preferences past their bound', async () => {
      mockPrisma.userPreferences.findUnique.mockResolvedValue({ ui: { big: 'x'.repeat(70 * 1024) } });
      await expect(service.updateLayout(USER, { tab: 'mesures', blocks: [] })).rejects.toThrow('trop volumineuses');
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
      country: 'FR',
      siret: null,
      adeli: null,
      rpps: null,
      gln: null,
      rcc: null,
      vatMention: null,
      invoiceFooter: null,
      signature: null,
    });
  });

  describe('signature', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

    it('adds her PNG signature and makes it the one printed from now on', async () => {
      mockPrisma.practitionerSignature.create.mockResolvedValue({ id: 'sig-2' });
      mockPrisma.practitionerProfile.findUnique.mockResolvedValue({ userId: 'user-1', signature: { image: png } });
      const activity = await service.setSignature('user-1', { buffer: png, size: png.length });
      expect(mockPrisma.practitionerSignature.create).toHaveBeenCalledWith({
        data: { practitionerId: 'user-1', image: Uint8Array.from(png) },
      });
      expect(mockPrisma.practitionerProfile.upsert).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        create: { userId: 'user-1', signatureId: 'sig-2' },
        update: { signatureId: 'sig-2' },
      });
      expect(activity.signature).toBe(`data:image/png;base64,${png.toString('base64')}`);
    });

    it('refuses a file that is not a PNG, or too large', async () => {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0]);
      await expect(service.setSignature('user-1', { buffer: jpeg, size: jpeg.length })).rejects.toThrow('PNG');
      await expect(service.setSignature('user-1', { buffer: png, size: 600 * 1024 })).rejects.toThrow('500 Ko');
      await expect(service.setSignature('user-1', undefined)).rejects.toThrow('Aucun fichier');
      expect(mockPrisma.practitionerSignature.create).not.toHaveBeenCalled();
    });

    it('removes it from the invoices to come only', async () => {
      mockPrisma.practitionerProfile.findUnique.mockResolvedValue({ userId: 'user-1', signature: null });
      const activity = await service.removeSignature('user-1');
      expect(mockPrisma.practitionerProfile.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { signatureId: null },
      });
      expect(activity.signature).toBeNull();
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
