import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** A period of issue dates, as Paris days, both included. */
export class InvoicePeriodQueryDto {
  @ApiProperty({ example: '2026-11-01' })
  @Matches(DAY, { message: 'from doit être une date AAAA-MM-JJ' })
  from!: string;

  @ApiProperty({ example: '2026-11-30' })
  @Matches(DAY, { message: 'to doit être une date AAAA-MM-JJ' })
  to!: string;
}

export class CancelInvoiceDto {
  @ApiPropertyOptional({ description: 'Motif, facultatif (« séance offerte »)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** The mail of « Envoyer par mail », as she reviewed it (the PDF comes as the `pdf` file). */
export class SendInvoiceDto {
  @ApiProperty({ example: 'Facture n° 2026-0012' })
  @IsString()
  @MaxLength(200)
  subject!: string;

  @ApiProperty({ description: "Le message, modifiable avant l'envoi" })
  @IsString()
  @MaxLength(5000)
  body!: string;
}
