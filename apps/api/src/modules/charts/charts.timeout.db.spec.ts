/*
 * A chart that runs too long is cancelled by PostgreSQL itself, and reads as a clear 503. Runs when
 * TEST_DATABASE_URL points to a migrated database; skipped otherwise. Takes the timeout (10 s).
 */
import { ServiceUnavailableException } from '@nestjs/common';
import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { testPrisma } from '../../test/prisma';

import { ChartsService } from './charts.service';

vi.mock('./chart-source', async (original) => ({
  ...(await original<typeof import('./chart-source')>()),
  aggregateSql: () => Prisma.sql`SELECT pg_sleep(30)`,
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('a chart past the statement timeout', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = testPrisma(url);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('is cancelled in the database and answered with a 503', async () => {
    const started = Date.now();
    const error = await new ChartsService(prisma as any)
      .aggregate({ source: 'audit', metric: 'users', x: 'day', range: '2026-12-01..2026-12-03' }, { id: 'admin', role: UserRole.ADMIN }, '2026-12-10')
      .catch((e) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(Date.now() - started).toBeLessThan(15_000);
    // The timeout was local to the chart's transaction
    expect(await prisma.$queryRaw`SHOW statement_timeout`).toEqual([{ statement_timeout: '0' }]);
  }, 20_000);
});
