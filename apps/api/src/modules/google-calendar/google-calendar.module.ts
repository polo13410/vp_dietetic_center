import { Module } from '@nestjs/common';

import { CalendarSyncService } from './calendar-sync.service';
import { CalendarConnectionService } from './connection.service';
import { GoogleCalendarController } from './google-calendar.controller';

/** Appointments in the practitioners' Google Calendar (lot 17, docs/AGENDA_GOOGLE.md). */
@Module({
  controllers: [GoogleCalendarController],
  providers: [CalendarConnectionService, CalendarSyncService],
  exports: [CalendarConnectionService, CalendarSyncService],
})
export class GoogleCalendarModule {}
