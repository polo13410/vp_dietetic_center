import { Module } from '@nestjs/common';

import { CalendarSyncService } from './calendar-sync.service';
import { CalendarConnectionService } from './connection.service';
import { GoogleCalendarController } from './google-calendar.controller';
import { GoogleMailController } from './google-mail.controller';
import { MailConnectionService } from './mail-connection.service';

/** Appointments in the practitioners' Google Calendar (lot 17, docs/AGENDA_GOOGLE.md), and their invoices sent from Gmail. */
@Module({
  controllers: [GoogleCalendarController, GoogleMailController],
  providers: [CalendarConnectionService, CalendarSyncService, MailConnectionService],
  exports: [CalendarConnectionService, CalendarSyncService, MailConnectionService],
})
export class GoogleCalendarModule {}
