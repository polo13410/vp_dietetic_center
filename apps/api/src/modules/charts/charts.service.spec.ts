import { ServiceUnavailableException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { ChartsService } from './charts.service';

const ADMIN = { id: 'admin', role: UserRole.ADMIN };
const query = { source: 'audit', metric: 'users', x: 'day', range: '2026-12-01..2026-12-03' };
const prisma = { ...mockPrisma, $queryRaw: vi.fn() };
const service = new ChartsService(prisma as any);

describe('ChartsService.aggregate', () => {
  afterEach(() => vi.clearAllMocks());

  it('bounds the chart query in the database, in one transaction', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    await service.aggregate(query, ADMIN, '2026-12-10');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw.mock.calls[0][0].join('')).toMatch(/SET LOCAL statement_timeout = '10s'/);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('turns a query cancelled by the timeout into a clear 503', async () => {
    const cancelled = new Prisma.PrismaClientKnownRequestError('Raw query failed', {
      code: 'P2010',
      clientVersion: 'test',
      meta: {
        driverAdapterError: {
          cause: { kind: 'postgres', code: '57014', originalCode: '57014', originalMessage: 'canceling statement due to statement timeout' },
        },
      },
    });
    prisma.$queryRaw.mockRejectedValue(cancelled);
    const error = await service.aggregate(query, ADMIN, '2026-12-10').catch((e) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.message).toBe('Ce graphique prend trop de temps à calculer. Réduisez la période.');
  });

  it('lets other database errors through', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('boom'));
    await expect(service.aggregate(query, ADMIN, '2026-12-10')).rejects.toThrow('boom');
  });
});
