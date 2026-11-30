import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction, UserRole } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audited } from '../audit/audited.decorator';

import { CalendarSyncService } from './calendar-sync.service';
import { CalendarConnectionService } from './connection.service';
import { ConnectGoogleCalendarDto, UpdateGoogleCalendarDto } from './dto/google-calendar.dto';

/** Settings › Google Agenda: a practitioner links her calendar, where her appointments go. */
@ApiTags('me')
@ApiBearerAuth()
@Roles(UserRole.PRATICIENNE)
@Controller({ path: 'me/google-calendar', version: '1' })
export class GoogleCalendarController {
  constructor(
    private readonly connection: CalendarConnectionService,
    private readonly sync: CalendarSyncService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Mon Google Agenda : connecté ou non, avec quel compte' })
  status(@CurrentUser() user: AccessUser) {
    return this.connection.status(user.id);
  }

  @Post('connect')
  @Audited({ action: AuditAction.CREATE, entity: 'google_calendar', entityId: 'result:id' })
  @ApiOperation({ summary: "Connecter mon Google Agenda (code de la fenêtre d'autorisation Google)" })
  connect(@CurrentUser() user: AccessUser, @Body() dto: ConnectGoogleCalendarDto) {
    return this.connection.connect(user.id, dto.code);
  }

  @Get('calendars')
  @ApiOperation({ summary: 'Mes agendas Google où les rendez-vous peuvent aller (le principal en premier)' })
  calendars(@CurrentUser() user: AccessUser) {
    return this.connection.listCalendars(user.id);
  }

  @Patch()
  @Audited({ action: AuditAction.UPDATE, entity: 'google_calendar' })
  @ApiOperation({ summary: "Inviter le patient par défaut ou non, choisir l'agenda des rendez-vous" })
  update(@CurrentUser() user: AccessUser, @Body() dto: UpdateGoogleCalendarDto) {
    return this.connection.updateSettings(user.id, dto);
  }

  @Post('sync')
  @HttpCode(200)
  @Audited({ action: AuditAction.UPDATE, entity: 'google_calendar' })
  @ApiOperation({
    summary: 'Envoyer à mon Google Agenda ce qui n’y est pas encore : rendez-vous en attente, et ceux à venir pris avant la connexion',
  })
  resync(@CurrentUser() user: AccessUser, @Query('only') only?: string) {
    // ?only=pending: after she picked another calendar, just what has to move there
    return this.sync.resyncMine(user.id, { pendingOnly: only === 'pending' });
  }

  @Delete()
  @Audited({ action: AuditAction.DELETE, entity: 'google_calendar', entityId: 'result:id' })
  @ApiOperation({ summary: "Déconnecter mon Google Agenda (l'accès est retiré chez Google)" })
  disconnect(@CurrentUser() user: AccessUser) {
    return this.connection.disconnect(user.id);
  }
}
