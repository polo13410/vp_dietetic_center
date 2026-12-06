import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { AppointmentStatus, AppointmentType } from '@prisma/client';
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
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { toArray } from '../../../common/table/table-query';
import { SORT_DIRS, type SortDir, TABLE_SORT_KEYS, type TableSortKey } from '../../../common/table/table-sort';

/**
 * The list view's query: page, sort (a column of the list, never a field name) and column
 * filters. The patient filter is a name: it only travels in the body of POST
 * /appointments/search, never in a URL (see AppointmentQueryDto).
 */
export class AppointmentSearchDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;
  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number = 20;
  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
  @ApiPropertyOptional({ enum: AppointmentStatus })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;

  @ApiPropertyOptional({ enum: TABLE_SORT_KEYS.appointments, default: 'startAt' })
  @IsOptional()
  @IsIn(TABLE_SORT_KEYS.appointments)
  sort?: TableSortKey<'appointments'>;

  @ApiPropertyOptional({ enum: SORT_DIRS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_DIRS)
  dir?: SortDir;

  @ApiPropertyOptional({ enum: AppointmentStatus, isArray: true })
  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(10)
  @IsEnum(AppointmentStatus, { each: true })
  statuses?: AppointmentStatus[];

  @ApiPropertyOptional({ enum: AppointmentType, isArray: true })
  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(10)
  @IsEnum(AppointmentType, { each: true })
  types?: AppointmentType[];

  @ApiPropertyOptional({ description: 'Nom ou prénom du patient contient (corps de la requête seulement)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  patient?: string;

  @ApiPropertyOptional({ description: 'Types de rendez-vous (libellés des formules)', isArray: true })
  @IsOptional()
  @toArray()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  formulas?: string[];

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1440) durationMin?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1440) durationMax?: number;
}

/** GET /appointments (the agenda and the patient's file): no patient name in a URL. */
export class AppointmentQueryDto extends OmitType(AppointmentSearchDto, ['patient'] as const) {}
