import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { AuditController } from './audit.controller';
import { AUDITED_KEY } from './audited.decorator';
import { filterSql, StatsService } from './stats.service';

describe('StatsService', () => {
  it('runs its grouped queries on the period and the previous one, then folds them', async () => {
    const prisma = { $queryRaw: vi.fn(async () => []), auditLog: { groupBy: vi.fn(async () => []) } };
    const stats = await new StatsService(prisma as any).stats('2026-12-01', '2026-12-07');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(7);
    // The totals query starts at the previous period, Paris midnight in winter time
    expect(prisma.$queryRaw.mock.calls[0]).toContainEqual(new Date('2026-11-23T23:00:00Z'));
    expect(stats.period).toEqual({ from: '2026-12-01', to: '2026-12-07', previousFrom: '2026-11-24', previousTo: '2026-11-30' });
    expect(stats.perDay).toHaveLength(7);
    expect(stats.users).toEqual([]);
  });
});

describe('filterSql', () => {
  it('narrows to a user and a network, as parameters', () => {
    expect(filterSql({}).sql).toBe('TRUE');
    const sql = filterSql({ userId: 'u1', network: '10.0.0.0/24' });
    expect(sql.sql).toContain('user_id = ?');
    expect(sql.sql).toContain('::inet <<= ?::inet');
    expect(sql.values).toEqual(['u1', '10.0.0.0/24']);
  });
});

describe('stats route', () => {
  const proto = AuditController.prototype as unknown as Record<string, () => unknown>;

  it('is a GET traced as a read of the journal', () => {
    expect(Reflect.getMetadata(PATH_METADATA, proto.stats)).toBe('stats');
    expect(Reflect.getMetadata(METHOD_METADATA, proto.stats)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(AUDITED_KEY, proto.stats)).toEqual({ action: 'READ', entity: 'audit_log' });
  });

  it('passes the period and the filter to the service', async () => {
    const statsService = { stats: vi.fn(async () => 'stats') };
    const controller = new AuditController({} as any, {} as any, statsService as any);
    expect(await controller.stats({ from: '2026-12-01', to: '2026-12-07', network: '10.0.0.0/24' })).toBe('stats');
    expect(statsService.stats).toHaveBeenCalledWith('2026-12-01', '2026-12-07', { userId: undefined, network: '10.0.0.0/24' });
  });
});
