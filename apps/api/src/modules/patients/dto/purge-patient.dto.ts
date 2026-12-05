import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

/** The patient's name typed again by the practitioner, in the body (never in the address). */
export class PurgePatientDto {
  @ApiProperty({ description: 'Prénom et nom du patient, retapés pour confirmer' })
  @IsString()
  @MaxLength(300)
  confirmName: string;
}
