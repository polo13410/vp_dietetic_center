import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConnectGoogleCalendarDto {
  @ApiProperty({ description: "Code d'autorisation donné par la fenêtre de consentement Google" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  code: string;
}

export class UpdateGoogleCalendarDto {
  @ApiProperty({ description: "« Inviter le patient » coché par défaut sur un nouveau rendez-vous" })
  @IsBoolean()
  inviteByDefault: boolean;
}
