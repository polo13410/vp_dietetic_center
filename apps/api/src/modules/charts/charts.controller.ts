import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Audited } from '../audit/audited.decorator';

import { ChartsService } from './charts.service';

/**
 * Charts over any registered source (CHART_SOURCES): one route for all, each source deciding who
 * may use it and which rows they count. The query is checked against the source, not by a DTO.
 */
@ApiTags('charts')
@ApiBearerAuth()
@Controller({ path: 'charts', version: '1' })
export class ChartsController {
  constructor(private readonly service: ChartsService) {}

  @Get('sources')
  @ApiOperation({ summary: 'Les sources de graphiques que je peux utiliser' })
  sources(@CurrentUser() user: AccessUser) {
    return this.service.sources(user);
  }

  @Get('sources/:source')
  @ApiOperation({ summary: 'Mesures et dimensions d’une source de graphiques' })
  describe(@Param('source') source: string, @CurrentUser() user: AccessUser) {
    return this.service.describe(source, user);
  }

  @Get('aggregate')
  @Audited({ action: AuditAction.READ, entity: 'chart', entityId: 'query:source' })
  @ApiOperation({ summary: 'Un graphique : mesure par valeur de l’axe X et de la répartition, sur une période et un filtre' })
  aggregate(@Query() query: Record<string, unknown>, @CurrentUser() user: AccessUser) {
    return this.service.aggregate(query, user);
  }
}
