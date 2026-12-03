import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { UpdateGoogleCalendarDto } from './google-calendar.dto';

/** Transforms and validates like the app's ValidationPipe; returns the messages. */
function messages(body: object) {
  const value = plainToInstance(UpdateGoogleCalendarDto, body);
  const errors = validateSync(value, { whitelist: true, forbidNonWhitelisted: true });
  return errors.flatMap((e) => Object.values(e.constraints ?? {}));
}

describe('UpdateGoogleCalendarDto', () => {
  it('accepts a Google event colour, or null for the calendar’s own', () => {
    for (const colorId of ['1', '7', '11', null]) expect(messages({ colorId })).toEqual([]);
    expect(messages({ inviteByDefault: false })).toEqual([]);
  });

  it('refuses any other colour', () => {
    for (const colorId of ['0', '12', '#039be5', 7, '']) {
      expect(messages({ colorId })).toEqual(["Cette couleur n'existe pas dans Google Agenda."]);
    }
  });

  it('no longer takes a calendar: her appointments always go to her main one', () => {
    expect(messages({ calendarId: 'cabinet@group.calendar.google.com' })).toEqual([
      expect.stringContaining('calendarId'),
    ]);
  });
});
