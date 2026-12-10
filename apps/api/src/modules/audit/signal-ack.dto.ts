import { IsOptional, IsString, MaxLength } from 'class-validator';

/** « C'est moi » on a signal: its key, and a code of the admin's app for high and review signals. */
export class SignalAckDto {
  @IsString() @MaxLength(300) key!: string;
  @IsOptional() @IsString() @MaxLength(20) code?: string;
}
