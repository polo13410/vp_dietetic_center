import { Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';

import { dateRange } from '../../common/table/table-query';
import type { SortDir, TableSortKey } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';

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
}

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
    default:
      return [{ createdAt: dir }, { id: 'asc' }];
  }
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
    const { page = 1, limit = 50, userId, action, entity, patientId, from, to, sort = 'createdAt', dir = 'desc' } = query;
    const { userIds, actions, entities, patientRef, ips, ipContains } = query;
    const and: Prisma.AuditLogWhereInput[] = [];
    if (userIds?.length) and.push({ userId: { in: userIds } });
    if (actions?.length) and.push({ action: { in: actions } });
    if (entities?.length) and.push({ entity: { in: entities } });
    const ref = patientRef?.trim().replace(/^#/, '').toLowerCase();
    if (ref) and.push({ patientId: { startsWith: ref } });
    if (ips?.length) and.push({ ipAddress: { in: ips } });
    if (ipContains) and.push({ ipAddress: { contains: ipContains, mode: 'insensitive' } });

    const where: Prisma.AuditLogWhereInput = {
      ...(userId ? { userId } : {}),
      ...(action ? { action } : {}),
      ...(entity ? { entity } : {}),
      ...(patientId ? { patientId } : {}),
      ...(from || to ? { createdAt: dateRange(from, to)! } : {}),
      ...(and.length ? { AND: and } : {}),
    };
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
    return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  /** The addresses the journal holds, each once, to filter it by them. */
  async ipAddresses(): Promise<string[]> {
    // shortcut: a scan of the whole journal, fine for a few practitioners; past that, limit it to a period
    const rows = await this.prisma.auditLog.findMany({
      where: { ipAddress: { not: null } },
      select: { ipAddress: true },
      distinct: ['ipAddress'],
      orderBy: { ipAddress: 'asc' },
    });
    return rows.map((r) => r.ipAddress!);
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
