/*
 * Statistics against a real PostgreSQL database: the raw SQL of the period (Paris days and hours,
 * period bounds, previous period, distinct patients, networks first seen, devices, last login).
 * Runs when TEST_DATABASE_URL points to a migrated database (CI does); skipped otherwise.
 * Other rows may share the database: assertions only look at this test's own user and patient ids.
 */
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { StatsService } from './stats.service';

const url = process.env.TEST_DATABASE_URL;
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36';

describe.skipIf(!url)('stats on a real database', () => {
  let prisma: PrismaClient;
  let service: StatsService;
  let userId: string;
  // Unique per run: a 10.x.y.0/24 network and patient ids nobody else uses
  const net = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const patient = randomUUID();
  // A /64 of its own: an old address, then a rotated one in the period
  const v6 = `fd00:${(1 + Math.floor(Math.random() * 0xffe)).toString(16)}:${(1 + Math.floor(Math.random() * 0xffe)).toString(16)}:1`;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: url });
    service = new StatsService(prisma as any);
    const user = await prisma.user.create({
      data: { email: `stats-${randomUUID()}@test.local`, firstName: 'Ana', lastName: 'Lys', role: 'ADMIN' },
    });
    userId = user.id;
    const row = (createdAt: string, extra: Record<string, unknown> = {}) => ({
      userId,
      action: 'READ' as const,
      entity: 'patient',
      deviceId: 'd1',
      userAgent: CHROME_WIN,
      ipAddress: `${net}.1`,
      createdAt: new Date(createdAt),
      ...extra,
    });
    await prisma.auditLog.createMany({
      data: [
        // Long before: the first time .1 was seen, and an old login
        row('2025-06-01T08:00:00Z', { action: 'LOGIN', entity: 'session' }),
        row('2026-01-10T08:00:00Z', { ipAddress: `${v6}::5` }), // the /64's first address
        // Previous period (2026-11-24 → 11-30): 2 entries
        row('2026-11-25T09:00:00Z', { patientId: patient }),
        row('2026-11-30T22:30:00Z', { patientId: patient }), // 23 h 30 in Paris on 11-30: still previous
        // Period 2026-12-01 → 12-07
        row('2026-11-30T23:30:00Z', { patientId: patient }), // Tuesday 12-01, 0 h 30 in Paris
        row('2026-12-01T08:00:00Z', { action: 'LOGIN', entity: 'session', ipAddress: `${net}.2` }), // first time .2
        row('2026-12-03T09:00:00Z', { action: 'LOGOUT', entity: 'session', ipAddress: `${v6}::6` }), // the /64 is not new
        row('2026-12-01T08:05:00Z', { action: 'EXPORT', patientId: patient, deviceId: null }),
        row('2026-12-07T22:59:00Z', { action: 'LOGIN_FAILED', entity: 'session' }), // Monday 12-07, 23 h 59 in Paris
        // After the period
        row('2026-12-07T23:00:00Z', { patientId: patient }),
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

  it('sums the period in Paris days and compares it with the previous one', async () => {
    const stats = await service.stats('2026-12-01', '2026-12-07');
    const me = stats.users.find((u) => u.id === userId)!;
    expect(me).toMatchObject({ name: 'Ana Lys', accesses: 5, patients: 1, lastLogin: '2026-12-01T08:00:00.000Z' });
    expect(me.devices).toEqual([
      { id: 'd1', label: 'Chrome · Windows', accesses: 4, firstSeen: '2026-11-30T23:30:00.000Z', lastSeen: '2026-12-07T22:59:00.000Z' },
      { id: null, label: 'Chrome · Windows', accesses: 1, firstSeen: '2026-12-01T08:05:00.000Z', lastSeen: '2026-12-01T08:05:00.000Z' },
    ]);
    expect(me.networks).toEqual([
      { network: `${net}.0/24`, ips: [`${net}.1`, `${net}.2`], accesses: 4 },
      { network: `${v6}::/64`, ips: [`${v6}::6`], accesses: 1 },
    ]);
    expect(stats.networks.find((n) => n.network === `${v6}::/64`)).toMatchObject({ firstSeen: '2026-01-10T08:00:00.000Z', isNew: false });

    const network = stats.networks.find((n) => n.network === `${net}.0/24`)!;
    expect(network).toMatchObject({ accesses: 4, firstSeen: '2025-06-01T08:00:00.000Z', lastSeen: '2026-12-07T22:59:00.000Z', isNew: false });

    expect(stats.topPatients.find((p) => p.patientId === patient)).toEqual({ ref: `#${patient.slice(0, 8)}`, patientId: patient, accesses: 2, users: 1 });

    expect(stats.perDay.map((d) => d.day)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    expect(stats.perDay[0].counts).toMatchObject({ READ: expect.any(Number), LOGIN: expect.any(Number), EXPORT: expect.any(Number) });
    expect(stats.perDay[6].counts.LOGIN_FAILED).toBeGreaterThanOrEqual(1);
    // Tuesday 0 h and Monday 23 h in Paris
    expect(stats.heatmap[1 * 24 + 0]).toBeGreaterThanOrEqual(1);
    expect(stats.heatmap[0 * 24 + 23]).toBeGreaterThanOrEqual(1);
  });

  it('narrows every figure to one user or one network', async () => {
    const mine = await service.stats('2026-12-01', '2026-12-07', { userId });
    expect(mine.users.map((u) => u.id)).toEqual([userId]);
    expect(mine.totals.accesses).toMatchObject({ value: 5, previous: 2 });

    const v4 = await service.stats('2026-12-01', '2026-12-07', { userId, network: `${net}.0/24` });
    expect(v4.networks.map((n) => n.network)).toEqual([`${net}.0/24`]);
    expect(v4.totals.accesses.value).toBe(4);
    // The /64 keeps its first sighting from before the period
    const v6only = await service.stats('2026-12-01', '2026-12-07', { network: `${v6}::/64` });
    expect(v6only.networks).toEqual([expect.objectContaining({ network: `${v6}::/64`, isNew: false })]);
  });

  it('counts the totals of both periods', async () => {
    // Only this test's rows on a period of its own: nobody else writes in 2025-06
    const stats = await service.stats('2025-06-01', '2025-06-01');
    expect(stats.totals.logins).toMatchObject({ value: 1, previous: 0, delta: null });
    expect(stats.networks.find((n) => n.network === `${net}.0/24`)).toMatchObject({ isNew: true });

    const shared = await service.stats('2026-12-01', '2026-12-07');
    expect(shared.totals.accesses.value).toBeGreaterThanOrEqual(4);
    expect(shared.totals.accesses.previous).toBeGreaterThanOrEqual(2);
  });
});
