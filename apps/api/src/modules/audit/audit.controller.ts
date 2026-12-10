import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuditAction, UserRole } from '@prisma/client';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { SIGN_IN_LIMIT } from '../auth/auth.controller';

import { AuditQueryDto, SignalHistoryQueryDto } from './audit-query.dto';
import { AuditService } from './audit.service';
import { Audited } from './audited.decorator';
import { SignalAckDto } from './signal-ack.dto';
import { SignalsService } from './signals.service';
import { StatsQueryDto } from './stats-query.dto';
import { StatsService } from './stats.service';

@ApiTags('audit')
@ApiBearerAuth()
@Roles(UserRole.ADMIN)
@Controller({ path: 'audit-logs', version: '1' })
export class AuditController {
  constructor(
    private readonly service: AuditService,
    private readonly signalsService: SignalsService,
    private readonly statsService: StatsService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Journal d'accès : qui a consulté ou modifié quoi, et quand (admin)" })
  findAll(@Query() query: AuditQueryDto) {
    return this.service.findAll(query);
  }

  @Get('ip-addresses')
  @ApiOperation({ summary: "Adresses IP présentes dans le journal (filtre, admin)" })
  ipAddresses() {
    return this.service.ipAddresses();
  }

  @Get('devices')
  @ApiOperation({ summary: 'Appareils présents dans le journal (filtre, admin)' })
  devices() {
    return this.service.devices();
  }

  @Get('stats')
  @Audited({ action: AuditAction.READ, entity: 'audit_log' })
  @ApiOperation({ summary: 'Statistiques de la période et de la précédente de même durée (admin)' })
  stats(@Query() query: StatsQueryDto) {
    return this.statsService.stats(query.from, query.to, { userId: query.userId, network: query.network });
  }

  // Not @Audited: called each time the app opens; the stats route writes the READ entry of the screen
  @Get('signals/count')
  @ApiOperation({ summary: 'Nombre de signaux forts ou à vérifier non acquittés (bandeau, admin)' })
  signalCount() {
    return this.signalsService.count();
  }

  @Get('signals/history')
  @ApiOperation({ summary: 'Historique des acquittements et des coupures de sessions (admin)' })
  signalHistory(@Query() query: SignalHistoryQueryDto) {
    return this.signalsService.history(query.from, query.to, query.page);
  }

  @Get('signals')
  @ApiOperation({ summary: 'Signaux de sécurité des 7 derniers jours (admin)' })
  signals() {
    return this.signalsService.list();
  }

  // Not @Audited: the service traces the acknowledgement and a wrong code itself
  @Post('signals/ack')
  @HttpCode(HttpStatus.NO_CONTENT)
  // A 2FA code is checked here: same limit as the sign-in routes
  @Throttle(SIGN_IN_LIMIT)
  @ApiOperation({ summary: 'Acquitter un signal (« C’est moi »), code 2FA exigé pour un signal fort ou à vérifier (admin)' })
  acknowledgeSignal(@Body() dto: SignalAckDto, @CurrentUser() user: { id: string; deviceId?: string }, @Req() req: Request) {
    return this.signalsService.acknowledge(dto.key, dto.code, user, req.ip, req.headers['user-agent']);
  }

  @Get('export')
  @Audited({ action: AuditAction.EXPORT, entity: 'audit_log' })
  @ApiProduces('text/csv')
  @ApiOperation({ summary: 'Export CSV du journal filtré et trié, 10 000 lignes au plus (admin)' })
  async export(@Query() query: AuditQueryDto, @Res({ passthrough: true }) res: Response) {
    const csv = await this.service.exportCsv(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="journal-acces-${new Date().toISOString().slice(0, 10)}.csv"`);
    return csv;
  }
}
