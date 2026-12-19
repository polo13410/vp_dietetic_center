import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Country, Theme } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import {
  LAYOUT_SIZES,
  LAYOUT_TABS,
  MAX_TILE_TITLE,
  type LayoutSize,
  type LayoutTab,
  MAX_LAYOUT_BLOCKS,
} from '../../../common/layout/patient-layout';
import { type SortDir, TABLE_IDS, type TableId } from '../../../common/table/table-sort';
import { digitsOnly, IsAdeli, IsGln, IsRcc, IsRpps, IsSiret, rccOnly } from '../../../common/validation/identifiers';

/** PATCH /me/preferences/table-sort: the sort of one table. The column is checked against the table's list. */
export class UpdateTableSortDto {
  @ApiProperty({ enum: TABLE_IDS })
  @IsIn(TABLE_IDS, { message: 'Ce tableau n’existe pas.' })
  tableId!: TableId;

  @ApiProperty({ description: 'Colonne, parmi celles du tableau' })
  @IsString()
  @MaxLength(40)
  key!: string;

  @ApiProperty({ enum: ['asc', 'desc', 'none'], description: 'none : revenir à l’ordre par défaut' })
  @IsIn(['asc', 'desc', 'none'])
  dir!: SortDir | 'none';
}

const CHART_KEY = /^[a-zA-Z]{1,40}$/;

/** A chart pinned on a dashboard; its measure and axes are checked against its source by the service. */
export class ChartTileDto {
  @ApiProperty()
  @IsString()
  @Matches(/\S/, { message: 'Le titre du graphique ne peut pas être vide.' })
  @MaxLength(MAX_TILE_TITLE)
  title!: string;

  @ApiProperty() @Matches(CHART_KEY) source!: string;
  @ApiProperty() @Matches(CHART_KEY) metric!: string;
  @ApiProperty({ description: 'Pas de temps ou dimension' }) @Matches(CHART_KEY) x!: string;
  @ApiPropertyOptional() @IsOptional() @Matches(CHART_KEY) breakdown?: string;
  @ApiProperty({ description: 'Période relative (30d) ou « du..au »' }) @Matches(/^[a-z0-9.-]{2,30}$/) range!: string;
}

/** One block of a tab as she arranged it. Which blocks a tab has is checked by the service. */
export class LayoutBlockDto {
  @ApiProperty({ description: 'Bloc, parmi ceux de l’onglet' })
  @IsString()
  @MaxLength(60)
  id!: string;

  @ApiProperty({ enum: LAYOUT_SIZES })
  @IsIn(LAYOUT_SIZES)
  size!: LayoutSize;

  @ApiProperty()
  @IsBoolean()
  hidden!: boolean;

  @ApiPropertyOptional({ type: ChartTileDto, description: 'Un graphique épinglé (bloc « chart:… »)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChartTileDto)
  chart?: ChartTileDto;
}

/**
 * PATCH /me/preferences/layout: her layout of one tab of the patient's file, blocks in her order;
 * null brings back the default one. Display preferences only, nothing about a patient.
 */
export class UpdateLayoutDto {
  @ApiProperty({ enum: LAYOUT_TABS })
  @IsIn(LAYOUT_TABS, { message: 'Cet onglet ne peut pas être personnalisé.' })
  tab!: LayoutTab;

  @ApiProperty({ type: [LayoutBlockDto], nullable: true, description: 'null : revenir à la disposition par défaut' })
  @ValidateIf((_, value) => value !== null)
  @IsArray()
  @ArrayMaxSize(MAX_LAYOUT_BLOCKS)
  @ValidateNested({ each: true })
  @Type(() => LayoutBlockDto)
  blocks!: LayoutBlockDto[] | null;
}

/** Trims a text; an empty one means "no value" (null). */
export const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
/** Trims a text. */
export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Optional, but when sent it may be null (cleared). */
export const nullable = ValidateIf((_, value) => value !== null && value !== undefined);

export class UpdateMeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Le prénom ne peut pas être vide.' })
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Le nom ne peut pas être vide.' })
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({ nullable: true, example: '06 12 34 56 78' })
  @Transform(trimToNull)
  @nullable
  @IsString()
  @Matches(/^\+?[\d\s.()-]{6,20}$/, { message: 'Le numéro de téléphone n’est pas valide.' })
  phone?: string | null;

  @ApiPropertyOptional({ enum: Theme })
  @IsOptional()
  @IsEnum(Theme)
  theme?: Theme;
}

/** « Mon activité »: who she is, printed on her invoices. */
export class UpdateActivityDto {
  @ApiPropertyOptional({ nullable: true, description: 'Nom affiché sur les factures' })
  @Transform(trimToNull)
  @nullable
  @IsString()
  @MaxLength(200)
  practiceName?: string | null;

  @ApiPropertyOptional({ enum: Country, description: 'FR : euros, SIRET/ADELI/RPPS. CH : francs, GLN/RCC.' })
  @IsOptional()
  @IsEnum(Country)
  country?: Country;

  @ApiPropertyOptional({ nullable: true, description: '14 chiffres, espaces acceptés' })
  @Transform((params) => trimToNull({ value: digitsOnly(params.value) }))
  @nullable
  @IsSiret()
  siret?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'ADELI : 9 chiffres, espaces acceptés' })
  @Transform((params) => trimToNull({ value: digitsOnly(params.value) }))
  @nullable
  @IsAdeli()
  adeli?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'RPPS : 11 chiffres, espaces acceptés' })
  @Transform((params) => trimToNull({ value: digitsOnly(params.value) }))
  @nullable
  @IsRpps()
  rpps?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'GLN : 13 chiffres, espaces acceptés' })
  @Transform((params) => trimToNull({ value: digitsOnly(params.value) }))
  @nullable
  @IsGln()
  gln?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'RCC/ZSR : une lettre et 6 chiffres' })
  @Transform((params) => trimToNull({ value: rccOnly(params.value) }))
  @nullable
  @IsRcc()
  rcc?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'TVA non applicable, art. 261-4-1° du CGI' })
  @Transform(trimToNull)
  @nullable
  @IsString()
  @MaxLength(500)
  vatMention?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Mentions libres en bas de facture' })
  @Transform(trimToNull)
  @nullable
  @IsString()
  @MaxLength(2000)
  invoiceFooter?: string | null;
}
