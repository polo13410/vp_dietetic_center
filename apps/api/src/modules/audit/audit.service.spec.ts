import { beforeEach, describe, expect, it, vi } from 'vitest';

import { auditOrder, AuditService } from './audit.service';

describe('auditOrder', () => {
  it('maps each column of the journal to its order, newest first among equals', () => {
    expect(auditOrder('action', 'asc')[0]).toEqual({ action: 'asc' });
    expect(auditOrder('entity', 'desc')[0]).toEqual({ entity: 'desc' });
    expect(auditOrder('patientId', 'asc')[0]).toEqual({ patientId: { sort: 'asc', nulls: 'last' } });
    expect(auditOrder('createdAt', 'asc')).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
    expect(auditOrder('action', 'asc').slice(1)).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
  });
});

describe('AuditService', () => {
  const prisma = {
    auditLog: { create: vi.fn(), count: vi.fn().mockResolvedValue(120), findMany: vi.fn().mockResolvedValue([]) },
  };
  let service: AuditService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AuditService(prisma as any);
  });

  it('writes an entry', async () => {
    await service.log({ userId: 'u1', action: 'READ', entity: 'patient', patientId: 'p1', metadata: { route: '/x' } });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: { userId: 'u1', action: 'READ', entity: 'patient', patientId: 'p1', metadata: { route: '/x' } },
    });
  });

  it('lists the whole trail unfiltered, newest first, by page', async () => {
    const result = await service.findAll({ page: 2, limit: 50 });
    const args = prisma.auditLog.findMany.mock.calls[0][0];
    expect(args.where).toEqual({});
    expect(args).toMatchObject({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: 50, take: 50 });
    expect(result.meta).toEqual({ total: 120, page: 2, limit: 50, totalPages: 3 });
  });

  it('sorts by a column of the journal, then newest first', async () => {
    await service.findAll({ sort: 'user', dir: 'asc' });
    expect(prisma.auditLog.findMany.mock.calls[0][0].orderBy).toEqual([
      { user: { lastName: 'asc' } },
      { user: { firstName: 'asc' } },
      { createdAt: 'desc' },
      { id: 'asc' },
    ]);
    await service.findAll({ sort: 'ipAddress', dir: 'desc' });
    expect(prisma.auditLog.findMany.mock.calls[1][0].orderBy[0]).toEqual({ ipAddress: { sort: 'desc', nulls: 'last' } });
  });

  it('lists each address of the journal once', async () => {
    prisma.auditLog.findMany.mockResolvedValueOnce([{ ipAddress: '10.0.0.1' }, { ipAddress: '::1' }]);
    await expect(service.ipAddresses()).resolves.toEqual(['10.0.0.1', '::1']);
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ distinct: ['ipAddress'], where: { ipAddress: { not: null } } }));
  });

  it('filters by several users, actions, entities, a file reference and an IP', async () => {
    await service.findAll({
      userIds: ['u1', 'u2'],
      actions: ['READ', 'EXPORT'],
      entities: ['patient'],
      patientRef: '#1A2B',
      ips: ['10.0.0.1', '::1'],
    });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({
      AND: [
        { userId: { in: ['u1', 'u2'] } },
        { action: { in: ['READ', 'EXPORT'] } },
        { entity: { in: ['patient'] } },
        { patientId: { startsWith: '1a2b' } },
        { ipAddress: { in: ['10.0.0.1', '::1'] } },
      ],
    });
  });

  it('keeps the addresses containing a text', async () => {
    await service.findAll({ ipContains: '2a01:cb15' });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({
      AND: [{ ipAddress: { contains: '2a01:cb15', mode: 'insensitive' } }],
    });
  });

  it('filters by user, action, entity, patient and dates', async () => {
    await service.findAll({
      userId: 'u1',
      action: 'EXPORT',
      entity: 'document',
      patientId: 'p1',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({
      userId: 'u1',
      action: 'EXPORT',
      entity: 'document',
      patientId: 'p1',
      createdAt: { gte: new Date('2026-11-01'), lte: new Date('2026-11-30') },
    });
  });

  it('filters on one date bound only', async () => {
    await service.findAll({ from: '2026-11-01' });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({ createdAt: { gte: new Date('2026-11-01') } });
    await service.findAll({ to: '2026-11-30' });
    expect(prisma.auditLog.findMany.mock.calls[1][0].where).toEqual({ createdAt: { lte: new Date('2026-11-30') } });
  });

  it("gives one patient's history", async () => {
    await service.forPatient('p1');
    expect(prisma.auditLog.findMany.mock.calls[0][0]).toMatchObject({ where: { patientId: 'p1' }, take: 100 });
  });

  it('filters by device and labels each row', async () => {
    prisma.auditLog.findMany.mockResolvedValueOnce([{ id: 'a', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537' }]);
    const result = await service.findAll({ deviceIds: ['d1'] });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({ AND: [{ deviceId: { in: ['d1'] } }] });
    expect(result.data[0].deviceLabel).toBe('Chrome · Windows');
  });

  it('sorts by device, unknown devices last', () => {
    expect(auditOrder('device', 'asc')[0]).toEqual({ deviceId: { sort: 'asc', nulls: 'last' } });
  });

  it('lists each device once with the latest user agent and user', async () => {
    prisma.auditLog.findMany.mockResolvedValueOnce([
      { deviceId: 'd1', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/120', user: { firstName: 'Ada', lastName: 'Lovelace' } },
      { deviceId: 'd2', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537', user: { firstName: 'Bob', lastName: 'Ray' } },
    ]);
    await expect(service.devices()).resolves.toEqual([
      { id: 'd2', label: 'Chrome · Windows', user: 'Bob Ray' },
      { id: 'd1', label: 'Firefox · Windows', user: 'Ada Lovelace' },
    ]);
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ distinct: ['deviceId'], orderBy: { createdAt: 'desc' } }));
  });

  describe('exportCsv', () => {
    it('refuses more than 10 000 rows', async () => {
      prisma.auditLog.count.mockResolvedValueOnce(10_001);
      await expect(service.exportCsv({})).rejects.toThrow(
        'L’export est limité à 10 000 lignes. Réduisez la période ou ajoutez un filtre.',
      );
    });

    it('writes the headers and a row with a file reference, never a name or the full id', async () => {
      prisma.auditLog.count.mockResolvedValueOnce(1);
      prisma.auditLog.findMany.mockResolvedValueOnce([
        {
          createdAt: new Date('2026-12-01T08:30:00Z'),
          user: { firstName: 'Ada', lastName: 'Lovelace' },
          action: 'READ',
          entity: 'patient',
          patientId: '1a2b3c4d-1111-2222-3333-444455556666',
          ipAddress: '203.0.113.7',
          userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537',
        },
      ]);
      const csv = await service.exportCsv({});
      const [head, row] = csv.replace('\uFEFF', '').split('\r\n');
      expect(head).toBe('Date;Utilisateur;Action;Sur;Dossier;Adresse IP;Réseau;Appareil');
      expect(row).toBe('2026-12-01T08:30:00.000Z;Ada Lovelace;Consultation;Dossier patient;#1a2b3c4d;203.0.113.7;203.0.113.0/24;Chrome · Windows');
      expect(csv).not.toContain('1a2b3c4d-1111');
    });
  });
});
