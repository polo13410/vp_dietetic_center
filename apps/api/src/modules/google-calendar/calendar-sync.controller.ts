import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

import { Public } from '../../common/decorators/public.decorator';

import { CalendarSyncService } from './calendar-sync.service';
import { SchedulerGuard } from './scheduler.guard';

/** Called by Cloud Scheduler every few minutes: sends again what Google did not take. */
@ApiExcludeController()
@Public()
@SkipThrottle()
@UseGuards(SchedulerGuard)
@Controller({ path: 'internal/calendar-sync', version: '1' })
export class CalendarSyncController {
  constructor(private readonly sync: CalendarSyncService) {}

  @Post('retry')
  @HttpCode(200)
  retry() {
    return this.sync.retryPending();
  }
}
