import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';

import { toCsv } from '../../common/csv';
import { dateRange } from '../../common/table/table-query';
import type { SortDir, TableSortKey } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';

import { AUDIT_LABELS } from './audit-labels';
import { deviceLabel, networkOf } from './device';

export interface CreateAuditLogDto {
  userId: string;
  action: AuditAction;
  entity: string;
  entityId?: string;
  patientId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  deviceId?: string;
}

export interface AuditQuery {
  page?: number;
  limit?: number;
  userId?: string;
  action?: AuditAction;
  entity?: string;
  patientId?: string;
  from?: string;
  to?: string;
  sort?: TableSortKey<'audit'>;
  dir?: SortDir;
  userIds?: string[];
  actions?: AuditAction[];
  entities?: string[];
  /** Start of the file reference (« #1a2b3c4d » or « 1a2b ») */
  patientRef?: string;
  /** IP addresses */
  ips?: string[];
  /** Part of an IP address */
  ipContains?: string;
  /** Device ids, as GET /audit-logs/devices gives them */
  deviceIds?: string[];
}

const EXPORT_MAX_ROWS = 10_000;

const USER = { select: { id: true, firstName: true, lastName: true, email: true, role: true } };

/**
 * The database order of a sort key of the journal (whitelisted by the DTO), then the date
 * (newest first) and the id so that pages never overlap.
 */
export function auditOrder(sort: TableSortKey<'audit'>, dir: SortDir): Prisma.AuditLogOrderByWithRelationInput[] {
  const then: Prisma.AuditLogOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'asc' }];
  switch (sort) {
    case 'user':
      return [{ user: { lastName: dir } }, { user: { firstName: dir } }, ...then];
    case 'action':
      return [{ action: dir }, ...then];
    case 'entity':
      return [{ entity: dir }, ...then];
    case 'patientId':
      return [{ patientId: { sort: dir, nulls: 'last' } }, ...then];
    case 'ipAddress':
      return [{ ipAddress: { sort: dir, nulls: 'last' } }, ...then];
    case 'device':
      return [{ deviceId: { sort: dir, nulls: 'last' } }, ...then];
    default:
      return [{ createdAt: dir }, { id: 'asc' }];
  }
}

/** The filters of the journal as a Prisma condition (shared by the list and the export). */
function auditWhere(query: AuditQuery): Prisma.AuditLogWhereInput {
  const { userId, action, entity, patientId, from, to } = query;
  const { userIds, actions, entities, patientRef, ips, ipContains, deviceIds } = query;
  const and: Prisma.AuditLogWhereInput[] = [];
  if (userIds?.length) and.push({ userId: { in: userIds } });
  if (actions?.length) and.push({ action: { in: actions } });
  if (entities?.length) and.push({ entity: { in: entities } });
  const ref = patientRef?.trim().replace(/^#/, '').toLowerCase();
  if (ref) and.push({ patientId: { startsWith: ref } });
  if (ips?.length) and.push({ ipAddress: { in: ips } });
  if (ipContains) and.push({ ipAddress: { contains: ipContains, mode: 'insensitive' } });
  if (deviceIds?.length) and.push({ deviceId: { in: deviceIds } });
  return {
    ...(userId ? { userId } : {}),
    ...(action ? { action } : {}),
    ...(entity ? { entity } : {}),
    ...(patientId ? { patientId } : {}),
    ...(from || to ? { createdAt: dateRange(from, to)! } : {}),
    ...(and.length ? { AND: and } : {}),
  };
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(dto: CreateAuditLogDto) {
    return this.prisma.auditLog.create({
      data: { ...dto, metadata: dto.metadata as Prisma.InputJsonValue | undefined },
    });
  }

  /** The whole trail (admin), newest first unless sorted by another column. */
  async findAll(query: AuditQuery) {
    const { page = 1, limit = 50, sort = 'createdAt', dir = 'desc' } = query;
    const where = auditWhere(query);
    const [total, data] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        include: { user: USER },
        orderBy: auditOrder(sort, dir),
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: data.map((row) => ({ ...row, deviceLabel: deviceLabel(row.userAgent) })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /** The addresses the journal holds, each once, to filter it by them. */
  async ipAddresses(): Promise<string[]> {
    // groupBy is a GROUP BY in SQL; findMany's `distinct` would load every row and dedupe in memory.
    // shortcut: still scans the whole journal, fine for a few practitioners; past that, limit it to a period
    const rows = await this.prisma.auditLog.groupBy({
      by: ['ipAddress'],
      where: { ipAddress: { not: null } },
      orderBy: { ipAddress: 'asc' },
    });
    return rows.map((r) => r.ipAddress!);
  }

  /** The devices the journal holds, each once (latest user agent and user seen), to filter it by them. */
  async devices(): Promise<{ id: string; label: string; user: string }[]> {
    // DISTINCT ON in SQL: Prisma's `distinct` would load every row of the journal and dedupe in memory.
    // shortcut: still scans the whole journal, fine for a few practitioners; past that, limit it to a period
    const rows = await this.prisma.$queryRaw<{ id: string; userAgent: string | null; firstName: string; lastName: string }[]>`
      SELECT DISTINCT ON (a.device_id) a.device_id AS id, a.user_agent AS "userAgent", u.first_name AS "firstName", u.last_name AS "lastName"
      FROM audit_log a JOIN "user" u ON u.id = a.user_id
      WHERE a.device_id IS NOT NULL
      ORDER BY a.device_id, a.created_at DESC`;
    return rows
      .map((r) => ({ id: r.id, label: deviceLabel(r.userAgent), user: `${r.firstName} ${r.lastName}` }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }

  /** The filtered journal as a CSV (same sort as the list), without any patient name: a file reference only. */
  async exportCsv(query: AuditQuery): Promise<string> {
    const { sort = 'createdAt', dir = 'desc' } = query;
    const where = auditWhere(query);
    if ((await this.prisma.auditLog.count({ where })) > EXPORT_MAX_ROWS) {
      throw new BadRequestException('L’export est limité à 10 000 lignes. Réduisez la période ou ajoutez un filtre.');
    }
    const rows = await this.prisma.auditLog.findMany({
      where,
      include: { user: USER },
      orderBy: auditOrder(sort, dir),
      take: EXPORT_MAX_ROWS,
    });
    return toCsv([
      ['Date', 'Utilisateur', 'Action', 'Sur', 'Dossier', 'Adresse IP', 'Réseau', 'Appareil'],
      ...rows.map((r) => [
        r.createdAt.toISOString(),
        `${r.user.firstName} ${r.user.lastName}`,
        AUDIT_LABELS.actions[r.action] ?? r.action,
        AUDIT_LABELS.entities[r.entity] ?? r.entity,
        r.patientId ? `#${r.patientId.slice(0, 8)}` : '',
        r.ipAddress ?? '',
        networkOf(r.ipAddress) ?? '',
        deviceLabel(r.userAgent),
      ]),
    ]);
  }

  /** Who read or changed one patient's file, newest first. */
  async forPatient(patientId: string, limit = 100) {
    return this.prisma.auditLog.findMany({
      where: { patientId },
      include: { user: { select: { id: true, firstName: true, lastName: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
