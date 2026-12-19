/*
 * The journal against a real PostgreSQL database: the shared filter (exact address, networks,
 * IPv6, IPv4-mapped) and the two-step list (ids in SQL, rows by Prisma, in the ids' order).
 * Runs when TEST_DATABASE_URL points to a migrated database (CI does); skipped otherwise.
 * Other rows may share the database: every query is narrowed to this test's own user.
 */
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { testPrisma } from '../../test/prisma';

import { AuditService } from './audit.service';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('journal on a real database', () => {
  let prisma: PrismaClient;
  let service: AuditService;
  let userId: string;
  const net = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const v6 = `fd00:${(1 + Math.floor(Math.random() * 0xffe)).toString(16)}:1:1`;
  // Oldest first: .2, .20, mapped .3, v6, no address
  const ips = [`${net}.2`, `${net}.20`, `::ffff:${net}.3`, `${v6}::9`, null];

  beforeAll(async () => {
    prisma = testPrisma(url);
    service = new AuditService(prisma as any);
    const user = await prisma.user.create({
      data: { email: `journal-${randomUUID()}@test.local`, firstName: 'Ana', lastName: 'Lys', role: 'ADMIN' },
    });
    userId = user.id;
    await prisma.auditLog.createMany({
      data: ips.map((ipAddress, i) => ({
        userId,
        action: 'READ' as const,
        entity: 'patient',
        ipAddress,
        createdAt: new Date(Date.UTC(2026, 11, 1, 8, i)),
      })),
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
    await prisma.$disconnect();
  });

  const listed = async (query: object) =>
    (await service.findAll({ userIds: [userId], ...query })).data.map((r) => r.ipAddress);

  it('filters on one address exactly, a network of any prefix, IPv6 and IPv4-mapped addresses', async () => {
    // Not « .20 »: the old « contains » match took it
    expect(await listed({ ips: [`${net}.2`] })).toEqual([`${net}.2`]);
    expect(await listed({ ips: [`${net}.0/28`] })).toEqual([`::ffff:${net}.3`, `${net}.2`]);
    expect(await listed({ ips: [`${net}.0/24`] })).toEqual([`::ffff:${net}.3`, `${net}.20`, `${net}.2`]);
    expect(await listed({ ips: [`${net}.3`] })).toEqual([`::ffff:${net}.3`]);
    expect(await listed({ ips: [`::ffff:${net}.3`] })).toEqual([`::ffff:${net}.3`]);
    expect(await listed({ ips: [`${v6.split(':').slice(0, 2).join(':')}::/32`, `${net}.20`] })).toEqual([`${v6}::9`, `${net}.20`]);
  });

  it('sorts in SQL with empty addresses last, then pages without overlap', async () => {
    const all = await listed({ sort: 'ipAddress', dir: 'asc' });
    expect(all).toHaveLength(5);
    expect(all.at(-1)).toBeNull();
    expect(await listed({ sort: 'ipAddress', dir: 'desc' })).toEqual([...all.slice(0, 4).reverse(), null]);

    const first = await service.findAll({ userIds: [userId], limit: 2, page: 1 });
    const third = await service.findAll({ userIds: [userId], limit: 2, page: 3 });
    expect(first.meta).toMatchObject({ total: 5, totalPages: 3 });
    expect(first.data.map((r) => r.ipAddress)).toEqual([null, `${v6}::9`]);
    expect(third.data.map((r) => r.ipAddress)).toEqual([`${net}.2`]);
    expect(first.data[0].user).toMatchObject({ firstName: 'Ana', lastName: 'Lys' });
  });

  it('exports the same rows in the same order', async () => {
    const csv = await service.exportCsv({ userIds: [userId], from: '2026-12-01T08:01:00Z', to: '2026-12-01T08:03:00Z' });
    expect(csv.trim().split('\r\n').slice(1).map((line) => line.split(';')[5])).toEqual([`${v6}::9`, `::ffff:${net}.3`, `${net}.20`]);
  });
});
