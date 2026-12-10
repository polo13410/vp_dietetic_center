import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

import { SORT_DIRS, type SortDir, TABLE_SORT_KEYS, type TableSortKey } from '../../common/table/table-sort';

import { AuditFilterDto } from './audit-filter';

/** The journal's query: the shared filter, instants, a page. The sort is a column of the journal, never a field name. */
export class AuditQueryDto extends AuditFilterDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;

  @IsOptional() @IsIn(TABLE_SORT_KEYS.audit) sort?: TableSortKey<'audit'>;
  @IsOptional() @IsIn(SORT_DIRS) dir?: SortDir;
}

/** The history of acknowledgements and session cut-offs over a period, 20 a page. */
export class SignalHistoryQueryDto {
  // Paris days: turned into whole-day instants
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) from!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) to!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
