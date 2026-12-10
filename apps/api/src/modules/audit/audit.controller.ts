import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { AuditAction, UserRole } from '@prisma/client';
import type { Response } from 'express';

import { Roles } from '../../common/decorators/roles.decorator';

import { AuditQueryDto } from './audit-query.dto';
import { AuditService } from './audit.service';
import { Audited } from './audited.decorator';

@ApiTags('audit')
@ApiBearerAuth()
@Roles(UserRole.ADMIN)
@Controller({ path: 'audit-logs', version: '1' })
export class AuditController {
  constructor(private readonly service: AuditService) {}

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
