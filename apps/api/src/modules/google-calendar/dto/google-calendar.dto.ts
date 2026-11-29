import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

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

  @ApiPropertyOptional({ description: "Agenda des rendez-vous (`primary` : l'agenda principal)" })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  calendarId?: string;
}
