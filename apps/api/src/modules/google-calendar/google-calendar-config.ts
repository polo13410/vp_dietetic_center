import { parseTokenKey } from './token-crypto';

export interface GoogleCalendarConfig {
  /** Appointments are pushed to the practitioners' Google Calendar */
  enabled: boolean;
  /** OAuth client secret: needed to exchange the consent code for a refresh token */
  clientSecret: string;
  /** Key encrypting the refresh tokens in the database */
  tokenKey: Buffer | null;
  /** Service account of Cloud Scheduler, the only caller of the retry job */
  schedulerInvoker: string;
  /** Audience of its token (the API's URL, as set on the scheduler job) */
  schedulerAudience: string;
}

/**
 * Google Calendar sync (lot 17), on with CALENDAR_SYNC_ENABLED=true. Once on, the client secret
 * and the encryption key are required and a missing or malformed one stops the API at start-up:
 * better than appointments silently never reaching the calendar.
 */
export function googleCalendarConfig(env: NodeJS.ProcessEnv = process.env): GoogleCalendarConfig {
  const scheduler = {
    schedulerInvoker: env.CALENDAR_SYNC_INVOKER?.trim() ?? '',
    schedulerAudience: env.CALENDAR_SYNC_AUDIENCE?.trim() ?? '',
  };
  if (env.CALENDAR_SYNC_ENABLED !== 'true') return { enabled: false, clientSecret: '', tokenKey: null, ...scheduler };

  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  if (!clientSecret) throw new Error('CALENDAR_SYNC_ENABLED=true needs GOOGLE_CLIENT_SECRET');
  if (!env.GOOGLE_CLIENT_ID?.trim()) throw new Error('CALENDAR_SYNC_ENABLED=true needs GOOGLE_CLIENT_ID');
  if (!env.TOKEN_ENCRYPTION_KEY) throw new Error('CALENDAR_SYNC_ENABLED=true needs TOKEN_ENCRYPTION_KEY');

  return { enabled: true, clientSecret, tokenKey: parseTokenKey(env.TOKEN_ENCRYPTION_KEY), ...scheduler };
}
