import { isIP } from 'node:net';

import { AuditAction, Prisma } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateBy } from 'class-validator';

import { toArray } from '../../common/table/table-query';

// Narrower than /8 (IPv4) or /16 (IPv6) is no longer « a place »: a typo like /1 would match half the internet
const PREFIX = { 4: { min: 8, max: 32 }, 6: { min: 16, max: 128 } } as const;

/** One address (a host) or a network in CIDR notation: « 90.12.4.7 », « 90.12.4.0/24 », « 2a01:cb15::/32 ». */
export function isIpFilter(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const [ip, bits, ...rest] = value.split('/');
  // Hex, dots and colons only: no zone id (« fe80::1%eth0 ») that PostgreSQL's inet would refuse
  const family = /^[0-9a-f.:]{2,45}$/i.test(ip) ? isIP(ip) : 0;
  if (!family || rest.length) return false;
  if (bits === undefined) return true;
  const { min, max } = PREFIX[family as 4 | 6];
  return /^\d{1,3}$/.test(bits) && Number(bits) >= min && Number(bits) <= max;
}

/**
 * What the journal, its export and the dashboard are narrowed to (GET: ids, actions, references and
 * addresses, never a patient name). The values of one criterion are OR'ed, the criteria AND'ed.
 * A new criterion: a field here and a line in auditFilterSql().
 */
export class AuditFilterDto {
  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true, message: 'Utilisateur inconnu.' })
  userIds?: string[];

  @IsOptional() @toArray() @IsArray() @ArrayMaxSize(10) @IsEnum(AuditAction, { each: true }) actions?: AuditAction[];

  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  entities?: string[];

  /** Start of a file reference: « #1a2b3c4d » */
  @IsOptional() @Matches(/^#?[0-9a-f-]{1,36}$/i) patientRef?: string;

  /** Addresses or networks (CIDR, IPv4 from /8, IPv6 from /16) */
  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateBy(
    { name: 'ipFilter', validator: { validate: isIpFilter } },
    { each: true, message: 'Adresse IP ou réseau non reconnu (ex. 90.12.4.7 ou 90.12.4.0/24).' },
  )
  ips?: string[];

  /** Device ids, as GET /audit-logs/devices gives them */
  @IsOptional() @toArray() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) deviceIds?: string[];
}

export type AuditFilter = Pick<AuditFilterDto, keyof AuditFilterDto>;

/** « ::ffff:1.2.3.4 » is the IPv4 1.2.3.4, as networkOf() reads it. */
const plainIp = (ip: string) => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip;

/** The address of an entry of audit_log `a` as an inet; an IPv4 stored as « ::ffff:1.2.3.4 » reads as the IPv4. */
export const IP_INET = Prisma.sql`(CASE WHEN a.ip_address ILIKE '::ffff:%.%' THEN substr(a.ip_address, 8) ELSE a.ip_address END)::inet`;

/**
 * The filter as an SQL condition on audit_log aliased `a` (« TRUE » without any), every value a
 * parameter: shared by the dashboard, the journal and its export. `period`: instants, both included.
 */
export function auditFilterSql(filter: AuditFilter, period: { gte?: Date; lte?: Date } = {}): Prisma.Sql {
  const { userIds, actions, entities, patientRef, ips, deviceIds } = filter;
  const parts: Prisma.Sql[] = [];
  if (userIds?.length) parts.push(Prisma.sql`a.user_id = ANY(${userIds}::text[])`);
  if (actions?.length) parts.push(Prisma.sql`a.action::text = ANY(${actions}::text[])`);
  if (entities?.length) parts.push(Prisma.sql`a.entity = ANY(${entities}::text[])`);
  // Hexadecimal and dashes only (DTO): no LIKE wildcard can slip in
  const ref = patientRef?.trim().replace(/^#/, '').toLowerCase();
  if (ref) parts.push(Prisma.sql`a.patient_id LIKE ${`${ref}%`}`);
  // shortcut: casts each address to inet (no index); fine at a practice's volume
  if (ips?.length)
    parts.push(
      Prisma.sql`${IP_INET} <<= ANY(${ips.map(plainIp)}::inet[])`,
    );
  if (deviceIds?.length) parts.push(Prisma.sql`a.device_id = ANY(${deviceIds}::text[])`);
  if (period.gte) parts.push(Prisma.sql`a.created_at >= ${period.gte}`);
  if (period.lte) parts.push(Prisma.sql`a.created_at <= ${period.lte}`);
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
}
