import { Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';

import { PRACTICE_TIME_ZONE } from '../../common/paris-time';
import { PrismaService } from '../../prisma/prisma.service';

import { type AuditStats, foldStats, type StatsRows, statsPeriod } from './stats';

const TOP_PATIENTS = 10;

/** What the dashboard narrows the figures to, on top of the period. */
export interface StatsFilter {
  userId?: string;
  /** A network as the stats name it (« 192.168.1.0/24 », « 2a01:cb15:1:2::/64 ») */
  network?: string;
}

/** The filter as an SQL condition on audit_log (« TRUE » without one). */
export function filterSql({ userId, network }: StatsFilter): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (userId) parts.push(Prisma.sql`user_id = ${userId}`);
  // An IPv4 seen as « ::ffff:1.2.3.4 » belongs to its IPv4 network, as networkOf() counts it.
  // shortcut: casts each address of the period to inet (no index); fine at a practice's volume
  if (network)
    parts.push(
      Prisma.sql`(CASE WHEN ip_address ILIKE '::ffff:%.%' THEN substr(ip_address, 8) ELSE ip_address END)::inet <<= ${network}::inet`,
    );
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
}

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The period's figures next to the previous period of the same length: grouped queries, folded in
   * memory. A filter (one user, one network) applies to every figure but the first sightings.
   */
  async stats(from: string, to: string, filter: StatsFilter = {}): Promise<AuditStats> {
    const { period, current, previous } = statsPeriod(from, to);
    const { gte, lt } = current;
    const db = this.prisma;
    const only = filterSql(filter);
    const [totals, activity, users, userIps, userDevices, ipFirstSeen, lastLogins, topPatients] = await Promise.all([
      db.$queryRaw<StatsRows['totals']>`
        SELECT created_at >= ${gte} AS current, count(*) AS accesses,
          count(DISTINCT patient_id) FILTER (WHERE action IN ('READ', 'EXPORT')) AS patients,
          count(*) FILTER (WHERE action = 'EXPORT') AS exports,
          count(*) FILTER (WHERE action = 'LOGIN') AS logins,
          count(*) FILTER (WHERE action = 'LOGIN_FAILED') AS "failedLogins"
        FROM audit_log WHERE created_at >= ${previous.gte} AND created_at < ${lt} AND ${only}
        GROUP BY 1`,
      // created_at is a UTC timestamp without time zone: tag it UTC, then read it in Paris
      db.$queryRaw<StatsRows['activity']>`
        SELECT to_char(p, 'YYYY-MM-DD') AS day, extract(hour FROM p)::int AS hour, action::text AS action, count(*) AS n
        FROM (
          SELECT (created_at AT TIME ZONE 'UTC') AT TIME ZONE ${PRACTICE_TIME_ZONE} AS p, action
          FROM audit_log WHERE created_at >= ${gte} AND created_at < ${lt} AND ${only}
        ) t GROUP BY 1, 2, 3`,
      db.$queryRaw<StatsRows['users']>`
        SELECT a.user_id AS "userId", u.first_name AS "firstName", u.last_name AS "lastName", count(*) AS accesses,
          count(DISTINCT a.patient_id) FILTER (WHERE a.action IN ('READ', 'EXPORT')) AS patients
        FROM audit_log a JOIN "user" u ON u.id = a.user_id
        WHERE a.created_at >= ${gte} AND a.created_at < ${lt} AND ${only}
        GROUP BY 1, 2, 3`,
      db.$queryRaw<StatsRows['userIps']>`
        SELECT user_id AS "userId", ip_address AS ip, count(*) AS n, max(created_at) AS "lastSeen"
        FROM audit_log WHERE created_at >= ${gte} AND created_at < ${lt} AND ip_address IS NOT NULL AND ${only}
        GROUP BY 1, 2`,
      db.$queryRaw<StatsRows['userDevices']>`
        SELECT user_id AS "userId", device_id AS "deviceId", user_agent AS "userAgent", count(*) AS n,
          min(created_at) AS "firstSeen", max(created_at) AS "lastSeen"
        FROM audit_log WHERE created_at >= ${gte} AND created_at < ${lt} AND ${only}
        GROUP BY 1, 2, 3`,
      // Every address: a network is new only if none of its addresses was seen before (IPv6 privacy addresses rotate).
      // shortcut: scans the whole trail (no index on ip_address); keep a per-network first sighting if the stats get slow
      db.$queryRaw<StatsRows['ipFirstSeen']>`
        SELECT ip_address AS ip, min(created_at) AS "firstSeen" FROM audit_log
        WHERE ip_address IS NOT NULL GROUP BY 1`,
      db.auditLog
        .groupBy({ by: ['userId'], where: { action: AuditAction.LOGIN }, _max: { createdAt: true } })
        .then((rows) => rows.map((r) => ({ userId: r.userId, lastLogin: r._max.createdAt }))),
      db.$queryRaw<StatsRows['topPatients']>`
        SELECT patient_id AS "patientId", count(*) AS n, count(DISTINCT user_id) AS users
        FROM audit_log WHERE created_at >= ${gte} AND created_at < ${lt} AND patient_id IS NOT NULL AND ${only}
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${TOP_PATIENTS}`,
    ]);
    return foldStats(period, current, { totals, activity, users, userIps, userDevices, ipFirstSeen, lastLogins, topPatients });
  }
}
