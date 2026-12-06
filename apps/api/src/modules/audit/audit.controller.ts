import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import { Roles } from '../../common/decorators/roles.decorator';

import { AuditQueryDto } from './audit-query.dto';
import { AuditService } from './audit.service';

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
}
