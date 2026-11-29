import { randomBytes } from 'crypto';

import { describe, expect, it } from 'vitest';

import { googleCalendarConfig } from './google-calendar-config';

const key = randomBytes(32);
const complete = {
  CALENDAR_SYNC_ENABLED: 'true',
  GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secret',
  TOKEN_ENCRYPTION_KEY: key.toString('base64'),
};

describe('googleCalendarConfig', () => {
  it('is off unless asked for, whatever else is set', () => {
    expect(googleCalendarConfig({})).toEqual({
      enabled: false,
      clientSecret: '',
      tokenKey: null,
      schedulerInvoker: '',
      schedulerAudience: '',
    });
    expect(googleCalendarConfig({ ...complete, CALENDAR_SYNC_ENABLED: 'false' }).enabled).toBe(false);
  });

  it('gives the secret and the key once on', () => {
    expect(
      googleCalendarConfig({
        ...complete,
        CALENDAR_SYNC_INVOKER: 'scheduler@vp.iam.gserviceaccount.com',
        CALENDAR_SYNC_AUDIENCE: 'https://api.example.run.app',
      }),
    ).toEqual({
      enabled: true,
      clientSecret: 'secret',
      tokenKey: key,
      schedulerInvoker: 'scheduler@vp.iam.gserviceaccount.com',
      schedulerAudience: 'https://api.example.run.app',
    });
  });

  it('refuses to start without what it needs', () => {
    expect(() => googleCalendarConfig({ ...complete, GOOGLE_CLIENT_SECRET: ' ' })).toThrow('GOOGLE_CLIENT_SECRET');
    expect(() => googleCalendarConfig({ ...complete, GOOGLE_CLIENT_ID: '' })).toThrow('GOOGLE_CLIENT_ID');
    expect(() => googleCalendarConfig({ ...complete, TOKEN_ENCRYPTION_KEY: undefined })).toThrow('TOKEN_ENCRYPTION_KEY');
    expect(() => googleCalendarConfig({ ...complete, TOKEN_ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow('32 bytes');
  });
});
