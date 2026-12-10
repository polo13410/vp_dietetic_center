import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';

import { toCsv } from '../../common/csv';
import { dateRange } from '../../common/table/table-query';
import type { SortDir, TableSortKey } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';

import { auditFilterSql } from './audit-filter';
import { AUDIT_LABELS } from './audit-labels';
import type { AuditQueryDto } from './audit-query.dto';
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

const EXPORT_MAX_ROWS = 10_000;

const USER = { select: { id: true, firstName: true, lastName: true, email: true, role: true } };

/**
 * The ORDER BY of a sort key of the journal (whitelisted by the DTO), then the date (newest first)
 * and the id so that pages never overlap. On audit_log `a` joined to "user" `u`.
 */
export function auditOrderSql(sort: TableSortKey<'audit'>, dir: SortDir): Prisma.Sql {
  const by = Prisma.raw(dir === 'asc' ? 'ASC' : 'DESC');
  const then = Prisma.sql`a.created_at DESC, a.id ASC`;
  switch (sort) {
    case 'user':
      return Prisma.sql`u.last_name ${by}, u.first_name ${by}, ${then}`;
    case 'action':
      return Prisma.sql`a.action ${by}, ${then}`;
    case 'entity':
      return Prisma.sql`a.entity ${by}, ${then}`;
    case 'patientId':
      return Prisma.sql`a.patient_id ${by} NULLS LAST, ${then}`;
    case 'ipAddress':
      return Prisma.sql`a.ip_address ${by} NULLS LAST, ${then}`;
    case 'device':
      return Prisma.sql`a.device_id ${by} NULLS LAST, ${then}`;
    default:
      return Prisma.sql`a.created_at ${by}, a.id ASC`;
  }
}

const whereOf = (query: AuditQueryDto) => auditFilterSql(query, dateRange(query.from, query.to) ?? {});

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(dto: CreateAuditLogDto) {
    return this.prisma.auditLog.create({
      data: { ...dto, metadata: dto.metadata as Prisma.InputJsonValue | undefined },
    });
  }

  /** The whole trail (admin), newest first unless sorted by another column. */
  async findAll(query: AuditQueryDto) {
    const { page = 1, limit = 50 } = query;
    const [total, ids] = await Promise.all([this.count(query), this.pageIds(query, limit, (page - 1) * limit)]);
    const data = await this.withUsers(ids);
    return {
      data: data.map((row) => ({ ...row, deviceLabel: deviceLabel(row.userAgent) })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private async count(query: AuditQueryDto): Promise<number> {
    const [{ n }] = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM audit_log a WHERE ${whereOf(query)}`;
    return Number(n);
  }

  /** The ids of a page of the filtered journal, in its order: raw SQL, as Prisma cannot express `inet <<=`. */
  private async pageIds(query: AuditQueryDto, take: number, skip = 0): Promise<string[]> {
    const { sort = 'createdAt', dir = 'desc' } = query;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT a.id FROM audit_log a JOIN "user" u ON u.id = a.user_id
      WHERE ${whereOf(query)} ORDER BY ${auditOrderSql(sort, dir)} LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => r.id);
  }

  /** These entries with their user, in the order of the ids. */
  private async withUsers(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.auditLog.findMany({ where: { id: { in: ids } }, include: { user: USER } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => byId.get(id) ?? []);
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

  /** The devices the journal holds (or these ones), each once (latest user agent and user seen), to filter it by them. */
  async devices(ids?: string[]): Promise<{ id: string; label: string; user: string }[]> {
    // DISTINCT ON in SQL: Prisma's `distinct` would load every row of the journal and dedupe in memory.
    // shortcut: still scans the whole journal, fine for a few practitioners; past that, limit it to a period
    const rows = await this.prisma.$queryRaw<{ id: string; userAgent: string | null; firstName: string; lastName: string }[]>`
      SELECT DISTINCT ON (a.device_id) a.device_id AS id, a.user_agent AS "userAgent", u.first_name AS "firstName", u.last_name AS "lastName"
      FROM audit_log a JOIN "user" u ON u.id = a.user_id
      WHERE a.device_id IS NOT NULL AND (${!ids} OR a.device_id = ANY(${ids ?? []}::text[]))
      ORDER BY a.device_id, a.created_at DESC`;
    return rows
      .map((r) => ({ id: r.id, label: deviceLabel(r.userAgent), user: `${r.firstName} ${r.lastName}` }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }

  /** The filtered journal as a CSV (same sort as the list), without any patient name: a file reference only. */
  async exportCsv(query: AuditQueryDto): Promise<string> {
    if ((await this.count(query)) > EXPORT_MAX_ROWS) {
      throw new BadRequestException('L’export est limité à 10 000 lignes. Réduisez la période ou ajoutez un filtre.');
    }
    const rows = await this.withUsers(await this.pageIds(query, EXPORT_MAX_ROWS));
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
