import { ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { type ChartSource, parisTime } from '../charts/chart-source';

import { AuditFilterDto, auditFilterSql, IP_INET } from './audit-filter';
import { AUDIT_LABELS } from './audit-labels';
import { AuditService } from './audit.service';

const local = parisTime(Prisma.sql`a.created_at`);
const fixed = (labels: Record<string, string>) => () => new Map(Object.entries(labels));
const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/**
 * The audit trail as a chart source: admins only, every entry. Values are ids, actions, addresses
 * and file references, as the journal shows them; never a patient's name.
 */
export const auditChartSource: ChartSource<AuditFilterDto> = {
  label: 'Journal d’accès',
  model: 'AuditLog',
  from: Prisma.sql`audit_log a`,
  date: Prisma.sql`a.created_at`,
  rows: (user) => {
    if (user.role !== UserRole.ADMIN) throw new ForbiddenException('Le journal d’accès est réservé aux administrateurs.');
    return Prisma.sql`TRUE`;
  },
  filter: { dto: AuditFilterDto, sql: (filter) => auditFilterSql(filter) },
  metrics: {
    accesses: { label: 'Accès', fn: 'count' },
    patients: { label: 'Dossiers distincts', fn: 'distinct', of: Prisma.sql`a.patient_id` },
    users: { label: 'Utilisateurs distincts', fn: 'distinct', of: Prisma.sql`a.user_id` },
  },
  dimensions: {
    user: {
      label: 'Utilisateur',
      sql: Prisma.sql`a.user_id`,
      filter: 'userIds',
      labels: async (db, keys) => {
        const users = await db.user.findMany({ where: { id: { in: keys } }, select: { id: true, firstName: true, lastName: true } });
        return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
      },
    },
    action: { label: 'Action', sql: Prisma.sql`a.action::text`, filter: 'actions', labels: fixed(AUDIT_LABELS.actions) },
    entity: { label: 'Sur', sql: Prisma.sql`a.entity`, filter: 'entities', labels: fixed(AUDIT_LABELS.entities) },
    ip: { label: 'Adresse IP', sql: Prisma.sql`a.ip_address`, filter: 'ips' },
    // /24 in IPv4, /64 in IPv6, as networkOf() (device.ts) groups them
    network: {
      label: 'Réseau',
      sql: Prisma.sql`network(set_masklen(${IP_INET}, CASE WHEN family(${IP_INET}) = 4 THEN 24 ELSE 64 END))::text`,
      filter: 'ips',
    },
    device: {
      label: 'Appareil',
      sql: Prisma.sql`a.device_id`,
      filter: 'deviceIds',
      labels: async (db, keys) =>
        new Map((await new AuditService(db).devices(keys)).map((d) => [d.id, `${d.label} — ${d.user}`])),
    },
    patient: {
      label: 'Dossier',
      sql: Prisma.sql`a.patient_id`,
      filter: 'patientRef',
      labels: (_, keys) => new Map(keys.map((k) => [k, `#${k.slice(0, 8)}`])),
    },
    weekday: {
      label: 'Jour de la semaine',
      sql: Prisma.sql`extract(isodow FROM ${local})::int::text`,
      domain: WEEKDAYS.map((label, i) => ({ key: String(i + 1), label })),
    },
    hourOfDay: {
      label: 'Heure',
      sql: Prisma.sql`extract(hour FROM ${local})::int::text`,
      domain: Array.from({ length: 24 }, (_, h) => ({ key: String(h), label: `${h} h` })),
    },
  },
};
