import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { SORT_DIRS, type SortDir, TABLE_SORT_KEYS, type TableSortKey } from '../../../common/table/table-sort';

export class PatientQueryDto {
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

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ description: 'true: archived patients only (default: current ones)' })
  @IsOptional()
  // Read the raw value: implicit conversion would turn "false" into true
  @Transform(({ obj }) => obj.archived === true || obj.archived === 'true')
  @IsBoolean()
  archived?: boolean;

  // ─── Sort: a column of the list, never a field name ─────────────────────────

  @ApiPropertyOptional({ enum: TABLE_SORT_KEYS.patients, default: 'name' })
  @IsOptional()
  @IsIn(TABLE_SORT_KEYS.patients)
  sort?: TableSortKey<'patients'>;

  @ApiPropertyOptional({ enum: SORT_DIRS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_DIRS)
  dir?: SortDir;

  // ─── Column filters ────────────────────────────────────────────────────────

  @ApiPropertyOptional({ description: 'Nom ou prénom contient (POST /patients/search seulement)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ description: 'Téléphone contient (POST /patients/search seulement)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(130) ageMin?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(130) ageMax?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(200) bmiMin?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(200) bmiMax?: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() lastAppointmentFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() lastAppointmentTo?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() archivedFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() archivedTo?: string;
}

/**
 * Listing without a search term (GET). A search term never goes in a URL, which every layer
 * logs (Cloud Run, nginx, the API): searches use POST /patients/search with the term in the body.
 * The same goes for the name and phone filters.
 */
export class PatientListQueryDto extends OmitType(PatientQueryDto, ['search', 'name', 'phone'] as const) {}
