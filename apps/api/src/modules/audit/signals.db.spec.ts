/*
 * Signals against a real PostgreSQL database: the baseline's raw SQL (hourly peak, hour of the week
 * in Paris time across a DST change, period bounds) and a list of signals.
 * Runs when TEST_DATABASE_URL points to a migrated database (CI does); skipped otherwise.
 */
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { testPrisma } from '../../test/prisma';

import { SignalsService } from './signals.service';

const url = process.env.TEST_DATABASE_URL;
const now = new Date('2026-12-10T10:00:00Z');
const since = new Date('2026-12-03T10:00:00Z'); // now − 7 days
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36';
const FIREFOX_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0) Gecko/20100101 Firefox/120.0';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1';

describe.skipIf(!url)('signals on a real database', () => {
  let prisma: PrismaClient;
  let service: SignalsService;
  let userId: string;

  beforeAll(async () => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    prisma = testPrisma(url);
    service = new SignalsService(prisma as any, {} as any, {} as any);
    const user = await prisma.user.create({
      data: { email: `signals-${randomUUID()}@test.local`, firstName: 'Ana', lastName: 'Lys', role: 'ADMIN' },
    });
    userId = user.id;
    const row = (createdAt: string, extra: Record<string, unknown> = {}) => ({
      userId,
      action: 'READ' as const,
      entity: 'patient',
      deviceId: 'd1',
      userAgent: CHROME_WIN,
      ipAddress: '10.1.2.3',
      createdAt: new Date(createdAt),
      ...extra,
    });
    await prisma.auditLog.createMany({
      data: [
        // Before the baseline period: first seen, but not a known device
        row('2026-08-01T08:00:00Z', { patientId: 'pX', deviceId: 'dOld' }),
        // Thursday, summer time: 08:00 UTC = 10 h in Paris
        row('2026-10-01T08:00:00Z', { patientId: 'p1' }),
        // Monday, winter time: 09:xx UTC = 10 h in Paris, 3 distinct patients in the hour
        row('2026-11-02T09:05:00Z', { patientId: 'pA' }),
        row('2026-11-02T09:10:00Z', { patientId: 'pB' }),
        row('2026-11-02T09:20:00Z', { patientId: 'pC' }),
        row('2026-11-02T09:40:00Z', { patientId: 'pA' }),
        // Wednesday evening: 20:30 UTC = 21 h 30 in Paris
        row('2026-11-04T20:30:00Z', { action: 'UPDATE', userAgent: FIREFOX_MAC, ipAddress: '2a01:cb15:1:2:3:4:5:6' }),
        // Thursday, 30 min before the window: still in the baseline (10 h in Paris)
        row('2026-12-03T09:30:00Z', { patientId: 'pD', deviceId: 'd2', userAgent: CHROME_ANDROID }),
        // In the window: a new device, then 3 failed codes within an hour
        row('2026-12-03T10:30:00Z', { patientId: 'pE', deviceId: 'd3', userAgent: SAFARI_IPHONE }),
        ...[0, 5, 10].map((m) =>
          row(`2026-12-09T08:${String(m).padStart(2, '0')}:00Z`, { action: 'LOGIN_FAILED', entity: 'session', ipAddress: '10.1.2.9' }),
        ),
      ],
    });
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (!prisma) return;
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
    await prisma.$disconnect();
  });

  it('learns the usual behaviour over the 90 days before the window', async () => {
    const b = (await (service as any).baselines([userId], since)).get(userId);
    expect(b.firstSeen).toEqual(new Date('2026-08-01T08:00:00Z'));
    expect([...b.devices].sort()).toEqual(['d1', 'd2']);
    expect([...b.labels].sort()).toEqual(['Chrome · Android', 'Chrome · Windows', 'Firefox · macOS']);
    expect([...b.networks].sort()).toEqual(['10.1.2.0/24', '2a01:cb15:1:2::/64']);
    expect(b.hourlyPeak).toBe(3);
    // 7 entries in the period; index = (ISO weekday − 1) × 24 + Paris hour
    expect(b.hourOfWeekShare[0 * 24 + 10]).toBeCloseTo(4 / 7); // Monday 10 h
    expect(b.hourOfWeekShare[3 * 24 + 10]).toBeCloseTo(2 / 7); // Thursday 10 h, summer and winter time
    expect(b.hourOfWeekShare[2 * 24 + 21]).toBeCloseTo(1 / 7); // Wednesday 21 h
    expect(b.hourOfWeekShare[3 * 24 + 11]).toBe(0); // the window's entry is not in the baseline
    expect(b.hourOfWeekShare.reduce((a: number, x: number) => a + x, 0)).toBeCloseTo(1);
  });

  it('lists the signals of the window', async () => {
    const mine = (await service.list()).filter((s) => s.userId === userId);
    expect(mine.find((s) => s.rule === 'failed_2fa')).toMatchObject({
      key: `failed_2fa:${userId}:2026-12-09T08:00:00.000Z`,
      level: 'high',
      value: 3,
      acknowledged: false,
      user: { id: userId, firstName: 'Ana', lastName: 'Lys' },
    });
    expect(mine.filter((s) => s.rule === 'new_device').map((s) => s.key)).toEqual([`new_device:${userId}:d3`]);
  });
});
