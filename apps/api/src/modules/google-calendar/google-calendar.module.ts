import { Module } from '@nestjs/common';

import { CalendarSyncController } from './calendar-sync.controller';
import { CalendarSyncService } from './calendar-sync.service';
import { CalendarConnectionService } from './connection.service';
import { GoogleCalendarController } from './google-calendar.controller';
import { SchedulerGuard } from './scheduler.guard';

/** Appointments in the practitioners' Google Calendar (lot 17, docs/AGENDA_GOOGLE.md). */
@Module({
  controllers: [GoogleCalendarController, CalendarSyncController],
  providers: [CalendarConnectionService, CalendarSyncService, SchedulerGuard],
  exports: [CalendarConnectionService, CalendarSyncService],
})
export class GoogleCalendarModule {}
