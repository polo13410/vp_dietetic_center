import { Body, Controller, Delete, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction, UserRole } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audited } from '../audit/audited.decorator';

import { ConnectGoogleCalendarDto } from './dto/google-calendar.dto';
import { MailConnectionService } from './mail-connection.service';

/** Settings › Envoi des factures par Gmail: a practitioner sends her invoices from her Gmail. */
@ApiTags('me')
@ApiBearerAuth()
@Roles(UserRole.PRATICIENNE)
@Controller({ path: 'me/google-mail', version: '1' })
export class GoogleMailController {
  constructor(private readonly connection: MailConnectionService) {}

  @Get()
  @ApiOperation({ summary: 'Mon Gmail pour les factures : connecté ou non, avec quel compte' })
  status(@CurrentUser() user: AccessUser) {
    return this.connection.status(user.id);
  }

  @Post('connect')
  @Audited({ action: AuditAction.CREATE, entity: 'google_mail', entityId: 'result:id' })
  @ApiOperation({ summary: "Connecter mon Gmail pour envoyer les factures (code de la fenêtre d'autorisation Google)" })
  connect(@CurrentUser() user: AccessUser, @Body() dto: ConnectGoogleCalendarDto) {
    return this.connection.connect(user.id, dto.code);
  }

  @Delete()
  @Audited({ action: AuditAction.DELETE, entity: 'google_mail', entityId: 'result:id' })
  @ApiOperation({ summary: 'Déconnecter mon Gmail (l’accès est retiré chez Google si l’agenda ne l’utilise pas)' })
  disconnect(@CurrentUser() user: AccessUser) {
    return this.connection.disconnect(user.id);
  }
}
