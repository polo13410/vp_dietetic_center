import { Module } from '@nestjs/common';

import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';

import { InvoiceMailService } from './invoice-mail';
import { InvoicesController, PatientInvoicesController, SessionInvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { PayerInvoicesService } from './payer-invoices.service';
import { PatientCoveragesController, PayerInvoicesController, PayersController } from './payers.controller';
import { PayersService } from './payers.service';

@Module({
  imports: [GoogleCalendarModule],
  controllers: [
    InvoicesController,
    SessionInvoicesController,
    PatientInvoicesController,
    PayersController,
    PayerInvoicesController,
    PatientCoveragesController,
  ],
  providers: [InvoicesService, InvoiceMailService, PayerInvoicesService, PayersService],
  exports: [InvoicesService, PayersService],
})
export class InvoicesModule {}
