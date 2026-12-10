import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';

import { PRACTICE_TIME_ZONE, parisDays } from '../../common/paris-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';

import { AuditService } from './audit.service';
import { deviceLabel, networkOf } from './device';
import { BASELINE_DAYS, SIGNAL_WINDOW_DAYS } from './signal-rules';
import { type Baseline, evaluateSignals, type Signal } from './signals';


const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_PAGE = 20;
const LEVEL_ORDER = { high: 0, review: 1, info: 2 };

@Injectable()
export class SignalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  /** The signals of the last 7 days: high, then review, then info, newest first. */
  async list() {
    const signals = await this.evaluate();
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(signals.map((s) => s.userId))] } },
      select: { id: true, firstName: true, lastName: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return signals
      .map((s) => ({ ...s, user: byId.get(s.userId)! }))
      .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.at.getTime() - a.at.getTime());
  }

  /** High and review signals not acknowledged yet (the dashboard banner). */
  async count(): Promise<number> {
    return (await this.evaluate()).filter((s) => s.level !== 'info' && !s.acknowledged).length;
  }

  /** « C'est moi »: high and review need a code of the admin's app; a wrong one is traced and counts as a failed code. */
  async acknowledge(key: string, code: string | undefined, by: { id: string; deviceId?: string }, ip?: string, ua?: string) {
    const signal = (await this.evaluate()).find((s) => s.key === key);
    if (!signal) throw new NotFoundException('Ce signal n’existe plus.');
    if (signal.acknowledged) return;
    const entry = { userId: by.id, entity: 'security_signal', entityId: key, ipAddress: ip, userAgent: ua, deviceId: by.deviceId };
    if (signal.level !== 'info') {
      if (!code) throw new UnauthorizedException('Code de votre application d’authentification requis.');
      try {
        await this.auth.checkSecondFactor(by.id, code);
      } catch (err) {
        if (err instanceof UnauthorizedException) await this.audit.log({ ...entry, action: AuditAction.LOGIN_FAILED });
        throw err;
      }
    }
    await this.audit.log({ ...entry, action: AuditAction.UPDATE });
  }

  /** Acknowledgements, failed codes on them and session cut-offs over the period, newest first. */
  async history(from: string, to: string, page = 1) {
    const where: Prisma.AuditLogWhereInput = {
      createdAt: parisDays(from, to),
      OR: [{ entity: 'security_signal' }, { entity: 'session', action: AuditAction.UPDATE }],
    };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        select: {
          id: true,
          createdAt: true,
          action: true,
          entity: true,
          entityId: true,
          ipAddress: true,
          userAgent: true,
          user: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * HISTORY_PAGE,
        take: HISTORY_PAGE,
      }),
    ]);
    return {
      data: rows.map(({ userAgent, ...r }) => ({ ...r, network: networkOf(r.ipAddress), deviceLabel: deviceLabel(userAgent) })),
      meta: { total, page, limit: HISTORY_PAGE, totalPages: Math.ceil(total / HISTORY_PAGE) },
    };
  }

  private async evaluate(): Promise<(Signal & { acknowledged: boolean })[]> {
    const now = Date.now();
    const since = new Date(now - SIGNAL_WINDOW_DAYS * DAY_MS);
    const events = await this.prisma.auditLog.findMany({
      where: { createdAt: { gte: since } },
      select: {
        id: true,
        userId: true,
        action: true,
        entity: true,
        entityId: true,
        metadata: true,
        patientId: true,
        ipAddress: true,
        userAgent: true,
        deviceId: true,
        createdAt: true,
      },
    });
    const signals = evaluateSignals(events, await this.baselines([...new Set(events.map((e) => e.userId))], since));
    if (!signals.length) return [];
    // Signals span 7 days: an acknowledgement older than 8 days is about none of them
    const acks = await this.prisma.auditLog.findMany({
      where: { action: AuditAction.UPDATE, entity: 'security_signal', createdAt: { gte: new Date(now - (SIGNAL_WINDOW_DAYS + 1) * DAY_MS) } },
      select: { entityId: true },
    });
    const acked = new Set(acks.map((a) => a.entityId));
    return signals.map((s) => ({ ...s, acknowledged: acked.has(s.key) }));
  }

  /** Each user's usual behaviour over [since − 90 d, since). */
  private async baselines(userIds: string[], since: Date): Promise<Map<string, Baseline>> {
    const map = new Map<string, Baseline>();
    if (!userIds.length) return map;
    const start = new Date(since.getTime() - BASELINE_DAYS * DAY_MS);
    const inUsers = Prisma.join(userIds);
    const [seen, first, peaks, hours] = await Promise.all([
      // GROUP BY in SQL: findMany's distinct would load every row of the 90 days
      this.prisma.auditLog.groupBy({
        by: ['userId', 'deviceId', 'userAgent', 'ipAddress'],
        where: { userId: { in: userIds }, createdAt: { gte: start, lt: since } },
      }),
      this.prisma.auditLog.groupBy({ by: ['userId'], where: { userId: { in: userIds } }, _min: { createdAt: true } }),
      this.prisma.$queryRaw<{ userId: string; peak: number | bigint }[]>`
        SELECT user_id AS "userId", max(n) AS peak FROM (
          SELECT user_id, date_trunc('hour', created_at), count(DISTINCT patient_id) AS n
          FROM audit_log
          WHERE user_id IN (${inUsers}) AND created_at >= ${start} AND created_at < ${since}
            AND action IN ('READ', 'EXPORT') AND patient_id IS NOT NULL
          GROUP BY 1, 2
        ) t GROUP BY user_id`,
      // created_at is a UTC timestamp without time zone: tag it UTC, then read it in Paris
      this.prisma.$queryRaw<{ userId: string; dow: number; hour: number; n: number | bigint }[]>`
        SELECT user_id AS "userId", extract(isodow FROM p)::int AS dow, extract(hour FROM p)::int AS hour, count(*) AS n
        FROM (
          SELECT user_id, (created_at AT TIME ZONE 'UTC') AT TIME ZONE ${PRACTICE_TIME_ZONE} AS p
          FROM audit_log
          WHERE user_id IN (${inUsers}) AND created_at >= ${start} AND created_at < ${since}
        ) t GROUP BY 1, 2, 3`,
    ]);

    for (const userId of userIds) {
      map.set(userId, {
        firstSeen: null,
        devices: new Set(),
        labels: new Set(),
        networks: new Set(),
        hourlyPeak: 0,
        hourOfWeekShare: Array<number>(168).fill(0),
      });
    }
    for (const r of seen) {
      const b = map.get(r.userId)!;
      if (r.deviceId) b.devices.add(r.deviceId);
      b.labels.add(deviceLabel(r.userAgent));
      const network = networkOf(r.ipAddress);
      if (network) b.networks.add(network);
    }
    for (const r of first) map.get(r.userId)!.firstSeen = r._min.createdAt;
    for (const r of peaks) map.get(r.userId)!.hourlyPeak = Number(r.peak);
    const totals = new Map<string, number>();
    for (const r of hours) totals.set(r.userId, (totals.get(r.userId) ?? 0) + Number(r.n));
    for (const r of hours) map.get(r.userId)!.hourOfWeekShare[(r.dow - 1) * 24 + r.hour] = Number(r.n) / totals.get(r.userId)!;
    return map;
  }
}
