import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

import type { GoogleCalendarConfig } from './google-calendar-config';

/**
 * Only Cloud Scheduler may start the retry job: its request carries a token signed by Google
 * (OIDC) for the scheduler's service account, with the API's URL as audience. Anything else,
 * or an API where neither is configured, is refused.
 */
@Injectable()
export class SchedulerGuard implements CanActivate {
  private readonly client = new OAuth2Client();

  constructor(private readonly config: ConfigService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { schedulerInvoker, schedulerAudience } = this.config.get<GoogleCalendarConfig>('googleCalendar') ?? {};
    if (!schedulerInvoker || !schedulerAudience) throw new ForbiddenException();

    const header = String(context.switchToHttp().getRequest().headers.authorization ?? '');
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!idToken) throw new ForbiddenException();

    const ticket = await this.client.verifyIdToken({ idToken, audience: schedulerAudience }).catch(() => null);
    const payload = ticket?.getPayload();
    if (!payload?.email_verified || payload.email !== schedulerInvoker) throw new ForbiddenException();
    return true;
  }
}
