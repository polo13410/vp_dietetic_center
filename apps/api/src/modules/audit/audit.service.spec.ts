import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { auditOrderSql, AuditService } from './audit.service';

/** The SQL text and values of a $queryRaw call (a tagged template). */
const sqlOf = (call: unknown[]) => Prisma.sql(call[0] as string[], ...call.slice(1));

describe('auditOrderSql', () => {
  it('maps each column of the journal to its order, newest first among equals', () => {
    expect(auditOrderSql('action', 'asc').sql).toBe('a.action ASC, a.created_at DESC, a.id ASC');
    expect(auditOrderSql('patientId', 'asc').sql).toBe('a.patient_id ASC NULLS LAST, a.created_at DESC, a.id ASC');
    expect(auditOrderSql('ipAddress', 'desc').sql).toBe('a.ip_address DESC NULLS LAST, a.created_at DESC, a.id ASC');
    expect(auditOrderSql('device', 'asc').sql).toBe('a.device_id ASC NULLS LAST, a.created_at DESC, a.id ASC');
    expect(auditOrderSql('user', 'asc').sql).toBe('u.last_name ASC, u.first_name ASC, a.created_at DESC, a.id ASC');
    expect(auditOrderSql('createdAt', 'asc').sql).toBe('a.created_at ASC, a.id ASC');
    expect(auditOrderSql('createdAt', 'asc').values).toEqual([]);
  });
});

describe('AuditService', () => {
  const prisma = {
    auditLog: { create: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    $queryRaw: vi.fn(),
  };
  let service: AuditService;
  let total: number;
  let ids: string[];
  const pageCall = () => sqlOf(prisma.$queryRaw.mock.calls.find((c) => !c[0].join('').includes('count(*)'))!);
  const countCall = () => sqlOf(prisma.$queryRaw.mock.calls.find((c) => c[0].join('').includes('count(*)'))!);

  beforeEach(() => {
    vi.clearAllMocks();
    total = 120;
    ids = [];
    // The count, then the ids of the page; Prisma gives the rows back in any order
    prisma.$queryRaw.mockImplementation(async (strings: string[]) =>
      strings.join('').includes('count(*)') ? [{ n: BigInt(total) }] : ids.map((id) => ({ id })),
    );
    prisma.auditLog.findMany.mockImplementation(async () => [...ids].reverse().map((id) => ({ id, userAgent: null })));
    service = new AuditService(prisma as any);
  });

  it('writes an entry', async () => {
    await service.log({ userId: 'u1', action: 'READ', entity: 'patient', patientId: 'p1', metadata: { route: '/x' } });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: { userId: 'u1', action: 'READ', entity: 'patient', patientId: 'p1', metadata: { route: '/x' } },
    });
  });

  it('lists the whole trail unfiltered, newest first, by page: ids in SQL, then the rows in their order', async () => {
    ids = ['b', 'a', 'c'];
    const result = await service.findAll({ page: 2, limit: 50 });
    const page = pageCall();
    expect(page.sql).toContain('WHERE TRUE ORDER BY a.created_at DESC, a.id ASC LIMIT ? OFFSET ?');
    expect(page.values).toEqual([50, 50]);
    expect(countCall().sql).toBe('SELECT count(*) AS n FROM audit_log a WHERE TRUE');
    expect(prisma.auditLog.findMany.mock.calls[0][0]).toMatchObject({ where: { id: { in: ['b', 'a', 'c'] } } });
    expect(result.data.map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(result.meta).toEqual({ total: 120, page: 2, limit: 50, totalPages: 3 });
  });

  it('asks no rows for an empty page', async () => {
    total = 0;
    expect((await service.findAll({})).data).toEqual([]);
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('sorts by a column of the journal, then newest first', async () => {
    await service.findAll({ sort: 'user', dir: 'asc' });
    expect(pageCall().sql).toContain('ORDER BY u.last_name ASC, u.first_name ASC, a.created_at DESC, a.id ASC');
  });

  it('filters the list and the count alike, dates as instants', async () => {
    await service.findAll({ userIds: ['u1'], ips: ['10.0.0.0/24'], from: '2026-11-01T00:00:00Z', to: '2026-11-30T23:00:00Z' });
    for (const call of [pageCall(), countCall()]) {
      expect(call.sql).toContain('a.user_id = ANY(?::text[])');
      expect(call.sql).toContain('<<= ANY(?::inet[])');
      expect(call.sql).toContain('a.created_at >= ? AND a.created_at <= ?');
      expect(call.values.slice(0, 4)).toEqual([['u1'], ['10.0.0.0/24'], new Date('2026-11-01T00:00:00Z'), new Date('2026-11-30T23:00:00Z')]);
    }
  });

  it("gives one patient's history", async () => {
    await service.forPatient('p1');
    expect(prisma.auditLog.findMany.mock.calls[0][0]).toMatchObject({ where: { patientId: 'p1' }, take: 100 });
  });

  it('labels each row with its device', async () => {
    ids = ['a'];
    prisma.auditLog.findMany.mockResolvedValueOnce([{ id: 'a', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537' }]);
    const result = await service.findAll({ deviceIds: ['d1'] });
    expect(pageCall().sql).toContain('a.device_id = ANY(?::text[])');
    expect(result.data[0].deviceLabel).toBe('Chrome · Windows');
  });

  it('lists each address of the journal once', async () => {
    prisma.auditLog.groupBy.mockResolvedValueOnce([{ ipAddress: '10.0.0.1' }, { ipAddress: '::1' }]);
    await expect(service.ipAddresses()).resolves.toEqual(['10.0.0.1', '::1']);
    expect(prisma.auditLog.groupBy).toHaveBeenCalledWith(expect.objectContaining({ by: ['ipAddress'], where: { ipAddress: { not: null } } }));
  });

  it('lists each device once with the latest user agent and user', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      { id: 'd1', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/120', firstName: 'Ada', lastName: 'Lovelace' },
      { id: 'd2', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537', firstName: 'Bob', lastName: 'Ray' },
    ]);
    await expect(service.devices()).resolves.toEqual([
      { id: 'd2', label: 'Chrome · Windows', user: 'Bob Ray' },
      { id: 'd1', label: 'Firefox · Windows', user: 'Ada Lovelace' },
    ]);
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('DISTINCT ON (a.device_id)');
  });

  describe('exportCsv', () => {
    it('refuses more than 10 000 rows', async () => {
      total = 10_001;
      await expect(service.exportCsv({})).rejects.toThrow(
        'L’export est limité à 10 000 lignes. Réduisez la période ou ajoutez un filtre.',
      );
    });

    it('exports in the order of the list, at most 10 000 rows', async () => {
      total = 0;
      await service.exportCsv({ sort: 'ipAddress', dir: 'asc' });
      expect(pageCall().sql).toContain('ORDER BY a.ip_address ASC NULLS LAST');
      expect(pageCall().values.slice(-2)).toEqual([10_000, 0]);
    });

    it('writes the headers and a row with a file reference, never a name or the full id', async () => {
      ids = ['a'];
      prisma.auditLog.findMany.mockResolvedValueOnce([
        {
          id: 'a',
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
