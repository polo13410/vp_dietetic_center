import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

import { EVENT_COLOR_IDS } from '../event-mapper';

export class ConnectGoogleCalendarDto {
  @ApiProperty({ description: "Code d'autorisation donné par la fenêtre de consentement Google" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  code: string;
}

export class UpdateGoogleCalendarDto {
  @ApiPropertyOptional({ description: "« Inviter le patient » coché par défaut sur un nouveau rendez-vous" })
  @IsOptional()
  @IsBoolean()
  inviteByDefault?: boolean;

  @ApiPropertyOptional({
    description: "Couleur des rendez-vous dans Google Agenda (couleur d'événement Google), null : celle de l'agenda",
    enum: EVENT_COLOR_IDS,
    nullable: true,
  })
  // null goes through IsOptional: back to the calendar's colour
  @IsOptional()
  @IsIn(EVENT_COLOR_IDS, { message: "Cette couleur n'existe pas dans Google Agenda." })
  colorId?: string | null;
}
