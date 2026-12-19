/*
 * Charts against a real PostgreSQL database: the generated SQL (Paris days, empty steps, top values
 * and « Autres », distinct counts, filters, networks). Runs when TEST_DATABASE_URL points to a
 * migrated database; skipped otherwise. Every chart is filtered on this test's own user.
 */
import { randomUUID } from 'node:crypto';

import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parisDays } from '../../common/paris-time';
import { testPrisma } from '../../test/prisma';

import { parseChart } from './chart-query';
import { aggregateSql } from './chart-source';
import { ChartsService } from './charts.service';

const url = process.env.TEST_DATABASE_URL;
const ADMIN = { id: 'admin', role: UserRole.ADMIN };

describe.skipIf(!url)('charts on a real database', () => {
  let prisma: PrismaClient;
  let service: ChartsService;
  let userId: string;
  const net = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const [p1, p2] = [randomUUID(), randomUUID()];
  const chart = (query: Record<string, unknown>) =>
    service.aggregate({ source: 'audit', metric: 'accesses', x: 'day', range: '2026-12-01..2026-12-03', userIds: userId, ...query }, ADMIN, '2026-12-10');

  beforeAll(async () => {
    prisma = testPrisma(url);
    service = new ChartsService(prisma as any);
    const user = await prisma.user.create({
      data: { email: `charts-${randomUUID()}@test.local`, firstName: 'Iris', lastName: 'Bel', role: 'ADMIN' },
    });
    userId = user.id;
    const row = (createdAt: string, ip: string, extra: Record<string, unknown> = {}) => ({
      userId,
      action: 'READ' as const,
      entity: 'patient',
      ipAddress: ip,
      createdAt: new Date(createdAt),
      ...extra,
    });
    await prisma.auditLog.createMany({
      data: [
        row('2026-11-30T22:30:00Z', `${net}.1`), // 23 h 30 in Paris on 11-30: before the period
        row('2026-11-30T23:30:00Z', `${net}.1`, { patientId: p1 }), // 0 h 30 in Paris on 12-01 (a Tuesday)
        row('2026-12-01T09:00:00Z', `${net}.1`, { patientId: p1 }),
        row('2026-12-01T10:00:00Z', `${net}.2`, { patientId: p2, action: 'EXPORT' }),
        row('2026-12-03T10:00:00Z', `::ffff:${net}.3`, { action: 'LOGIN', entity: 'session' }),
        row('2026-12-03T11:00:00Z', 'fd00:1:2:3::5'),
        row('2026-12-03T23:00:00Z', `${net}.1`), // 0 h in Paris on 12-04: after the period
        // Ten more addresses on 11-20: the « Autres » of a breakdown by address
        ...Array.from({ length: 10 }, (_, i) => row('2026-11-20T10:00:00Z', `${net}.${100 + i}`, { patientId: i % 2 ? p1 : p2 })),
        row('2026-11-20T11:00:00Z', `${net}.100`, { patientId: p1 }),
        row('2026-11-20T12:00:00Z', `${net}.101`, { patientId: p1 }),
      ],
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

  it('stacks a user’s addresses per Paris day, empty days included', async () => {
    const data = await chart({ breakdown: 'ip' });
    expect(data.range).toEqual({ from: '2026-12-01', to: '2026-12-03' });
    expect(data.buckets).toEqual([
      { key: '2026-12-01', label: '2026-12-01', total: 3 },
      { key: '2026-12-02', label: '2026-12-02', total: 0 },
      { key: '2026-12-03', label: '2026-12-03', total: 2 },
    ]);
    expect(data.total).toBe(5);
    expect(data.series.map((s) => [s.label, s.total, s.values])).toEqual([
      [`${net}.1`, 2, [2, 0, 0]],
      [`::ffff:${net}.3`, 1, [0, 0, 1]],
      [`${net}.2`, 1, [1, 0, 0]],
      ['fd00:1:2:3::5', 1, [0, 0, 1]],
    ]);
  });

  it('ranks the addresses on the X axis, without a breakdown', async () => {
    const data = await chart({ x: 'ip' });
    expect(data.buckets.map((b) => [b.key, b.total])).toEqual([
      [`${net}.1`, 2],
      [`::ffff:${net}.3`, 1],
      [`${net}.2`, 1],
      ['fd00:1:2:3::5', 1],
    ]);
    expect(data.series).toEqual([]);
  });

  it('keeps the first 8 values and folds the rest in « Autres », distinct counts included', async () => {
    const range = '2026-11-20..2026-11-20';
    const byIp = await chart({ x: 'day', breakdown: 'ip', range });
    expect(byIp.series).toHaveLength(9);
    expect(byIp.series.slice(0, 2).map((s) => [s.label, s.total])).toEqual([
      [`${net}.100`, 2],
      [`${net}.101`, 2],
    ]);
    expect(byIp.series[8]).toMatchObject({ key: null, label: 'Autres', other: true, total: 2, values: [2] });
    expect(byIp.total).toBe(12);

    // Two distinct files in « Autres » as overall, not the sum of each address's
    const patients = await chart({ x: 'ip', metric: 'patients', range });
    expect(patients.buckets).toHaveLength(10);
    expect(patients.total).toBe(2);
    const files = await chart({ x: 'day', breakdown: 'ip', metric: 'patients', range });
    expect(files.series[8]).toMatchObject({ label: 'Autres', total: 2, values: [2] });
  });

  it('applies the shared filter', async () => {
    const data = await chart({ x: 'action', actions: ['EXPORT', 'LOGIN'] });
    expect(data.buckets).toEqual([
      { key: 'EXPORT', label: 'Téléchargement', total: 1 },
      { key: 'LOGIN', label: 'Connexion', total: 1 },
    ]);
    const network = await chart({ x: 'patient', ips: `${net}.0/24` });
    expect(network.buckets.map((b) => [b.label, b.total])).toEqual([
      [`#${p1.slice(0, 8)}`, 2],
      [`#${p2.slice(0, 8)}`, 1],
      ['Non renseigné', 1],
    ]);
  });

  it('groups addresses by network and reads hours and weekdays in Paris', async () => {
    const networks = await chart({ x: 'network' });
    expect(networks.buckets.map((b) => [b.key, b.total])).toEqual([
      [`${net}.0/24`, 4],
      ['fd00:1:2:3::/64', 1],
    ]);
    const weekdays = await chart({ x: 'weekday', breakdown: 'user' });
    expect(weekdays.buckets.map((b) => b.total)).toEqual([0, 3, 0, 2, 0, 0, 0]);
    expect(weekdays.buckets[1].label).toBe('Mardi');
    expect(weekdays.series).toMatchObject([{ key: userId, label: 'Iris Bel', values: [0, 3, 0, 2, 0, 0, 0] }]);
    const hours = await chart({ x: 'hourOfDay' });
    expect(hours.buckets).toHaveLength(24);
    expect(hours.buckets[0]).toEqual({ key: '0', label: '0 h', total: 1 });
    expect(hours.buckets[10].total).toBe(1);
  });

  it('steps by hour, week and month', async () => {
    const hours = await chart({ x: 'hour' });
    expect(hours.buckets).toHaveLength(72);
    expect(hours.buckets.find((b) => b.key === '2026-12-01T00')!.total).toBe(1);
    expect((await chart({ x: 'week' })).buckets).toEqual([{ key: '2026-11-30', label: '2026-11-30', total: 5 }]);
    expect((await chart({ x: 'month', range: '2026-11-01..2026-12-31' })).buckets.map((b) => [b.key, b.total])).toEqual([
      ['2026-11', 13],
      ['2026-12', 6],
    ]);
  });

  // A lookup per row re-ranked every row for each one: a distinct count over a month ran for minutes
  it('ranks the top values once, not per row', async () => {
    const q = parseChart({ source: 'audit', metric: 'users', x: 'day', breakdown: 'ip', range: '2026-12-01..2026-12-03' }, '2026-12-10');
    const sql = aggregateSql(q, Prisma.sql`TRUE`, parisDays(q.range.from, q.range.to));
    const plan = await prisma.$queryRaw<{ 'QUERY PLAN': string }[]>(Prisma.sql`EXPLAIN ${sql}`);
    expect(plan.map((r) => r['QUERY PLAN']).join('\n')).not.toMatch(/SubPlan/);
  });
});
