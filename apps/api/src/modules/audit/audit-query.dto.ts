import { AuditAction } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { toArray } from '../../common/table/table-query';
import { SORT_DIRS, type SortDir, TABLE_SORT_KEYS, type TableSortKey } from '../../common/table/table-sort';

/**
 * The journal's query (GET: it holds no patient name, only ids, actions and IP addresses).
 * The sort is a column of the journal, never a field name.
 */
export class AuditQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsEnum(AuditAction) action?: AuditAction;
  @IsOptional() @IsString() @MaxLength(40) entity?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;

  @IsOptional() @IsIn(TABLE_SORT_KEYS.audit) sort?: TableSortKey<'audit'>;
  @IsOptional() @IsIn(SORT_DIRS) dir?: SortDir;

  @IsOptional() @toArray() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) userIds?: string[];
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
  /** IP addresses, as GET /audit-logs/ip-addresses gives them */
  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(/^[0-9a-f.:]{1,45}$/i, { each: true })
  ips?: string[];
  /** Part of an IP address (« 2a01:cb15 »): every address containing it */
  @IsOptional() @Matches(/^[0-9a-f.:]{1,45}$/i) ipContains?: string;
  /** Device ids, as GET /audit-logs/devices gives them */
  @IsOptional() @toArray() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) deviceIds?: string[];
}

/** The history of acknowledgements and session cut-offs over a period, 20 a page. */
export class SignalHistoryQueryDto {
  // Paris days: turned into whole-day instants
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) from!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) to!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
