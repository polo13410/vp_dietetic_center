import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '@prisma/client';
import { User, UserRole } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audited } from '../audit/audited.decorator';

import { CreatePatientDto } from './dto/create-patient.dto';
import { PatientListQueryDto, PatientQueryDto } from './dto/patient-query.dto';
import { PurgePatientDto } from './dto/purge-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { PatientPurgeService } from './patient-purge.service';
import { PatientsService } from './patients.service';

@ApiTags('patients')
@ApiBearerAuth()
// Patient data: never admins (they manage the app, not patients)
@Roles(UserRole.PRATICIENNE, UserRole.ASSISTANTE)
@Controller({ path: 'patients', version: '1' })
export class PatientsController {
  constructor(
    private readonly patientsService: PatientsService,
    private readonly purgeService: PatientPurgeService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lister les patients (paginé, archivés à part)' })
  findAll(@CurrentUser() user: User, @Query() query: PatientListQueryDto) {
    return this.patientsService.findAll(user, query);
  }

  /** The search term travels in the body: a URL ends up in every log (see PatientListQueryDto). */
  @Post('search')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rechercher des patients (paginé, archivés à part)' })
  search(@CurrentUser() user: User, @Body() query: PatientQueryDto) {
    return this.patientsService.findAll(user, query);
  }

  @Get(':id')
  @Audited({ action: AuditAction.READ, entity: 'patient', patientId: 'param:id' })
  @ApiOperation({ summary: 'Fiche patient complète' })
  findOne(@Param('id') id: string, @CurrentUser() user: User) {
    return this.patientsService.findOne(id, user);
  }

  @Get(':id/export')
  @Header('Cache-Control', 'private, no-store')
  @Audited({ action: AuditAction.EXPORT, entity: 'patient', patientId: 'param:id' })
  @Roles(UserRole.PRATICIENNE)
  @ApiOperation({ summary: 'Toutes les données du patient (droit d’accès), pour le PDF du dossier' })
  exportAll(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AccessUser) {
    return this.patientsService.exportAll(id, user);
  }

  @Get(':id/access-log')
  @ApiOperation({ summary: 'Qui a consulté ou modifié ce dossier, et quand' })
  accessLog(@Param('id') id: string, @CurrentUser() user: User) {
    return this.patientsService.accessLog(id, user);
  }

  @Post()
  @Audited({ action: AuditAction.CREATE, entity: 'patient', patientId: 'result:id', entityId: 'result:id' })
  @Roles(UserRole.PRATICIENNE)
  @ApiOperation({ summary: 'Créer un patient' })
  create(@Body() dto: CreatePatientDto, @CurrentUser() user: User) {
    return this.patientsService.create(dto, user);
  }

  @Patch(':id')
  @Audited({ action: AuditAction.UPDATE, entity: 'patient', patientId: 'param:id' })
  @Roles(UserRole.PRATICIENNE)
  @ApiOperation({ summary: 'Mettre à jour un patient' })
  update(@Param('id') id: string, @Body() dto: UpdatePatientDto, @CurrentUser() user: User) {
    return this.patientsService.update(id, dto, user);
  }

  @Post(':id/archive')
  @Audited({ action: AuditAction.UPDATE, entity: 'patient', patientId: 'param:id' })
  @Roles(UserRole.PRATICIENNE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Archiver un patient (il sort des listes, son dossier reste intact)' })
  archive(@Param('id') id: string, @CurrentUser() user: User) {
    return this.patientsService.setArchived(id, true, user);
  }

  @Post(':id/unarchive')
  @Audited({ action: AuditAction.UPDATE, entity: 'patient', patientId: 'param:id' })
  @Roles(UserRole.PRATICIENNE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Désarchiver un patient' })
  unarchive(@Param('id') id: string, @CurrentUser() user: User) {
    return this.patientsService.setArchived(id, false, user);
  }

  /**
   * Permanent deletion of an archived patient: everything but her issued invoices. Her name, to
   * confirm, travels in the body. The audit row keeps the id only, without a patient link.
   */
  @Post(':id/purge')
  @Audited({ action: AuditAction.DELETE, entity: 'patient', entityId: 'param:id' })
  @Roles(UserRole.PRATICIENNE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer définitivement un patient archivé (ses factures émises restent)' })
  purge(@Param('id') id: string, @Body() dto: PurgePatientDto, @CurrentUser() user: User) {
    return this.purgeService.purge(id, dto.confirmName, user);
  }
}
