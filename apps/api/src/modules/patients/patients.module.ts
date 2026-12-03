import { Module } from '@nestjs/common';

import { DocumentsModule } from '../documents/documents.module';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';
import { PatientFileModule } from '../patient-file/patient-file.module';

import { PatientImportController } from './patient-import.controller';
import { PatientImportService } from './patient-import.service';
import { PatientPurgeService } from './patient-purge.service';
import { PatientsController } from './patients.controller';
import { PatientsService } from './patients.service';

@Module({
  // Documents and Google Calendar: a permanent deletion removes her files and calendar events
  imports: [PatientFileModule, DocumentsModule, GoogleCalendarModule],
  // The import first: « patients/import » is not a patient id
  controllers: [PatientImportController, PatientsController],
  providers: [PatientsService, PatientImportService, PatientPurgeService],
  exports: [PatientsService],
})
export class PatientsModule {}
