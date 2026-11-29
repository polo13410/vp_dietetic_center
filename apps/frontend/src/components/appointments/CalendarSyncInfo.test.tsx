import { describe, expect, it } from 'vitest';

import { calendarSyncLabel } from './CalendarSyncInfo';

describe('calendarSyncLabel', () => {
  it('says where the appointment stands with Google Calendar', () => {
    expect(calendarSyncLabel({ status: 'SCHEDULED', calendarSyncStatus: 'NONE' })).toBeNull();
    expect(calendarSyncLabel({ status: 'SCHEDULED' })).toBeNull();
    expect(calendarSyncLabel({ status: 'SCHEDULED', calendarSyncStatus: 'SYNCED', invitePatient: true })).toBe(
      'Dans l’agenda, invitation envoyée au patient',
    );
    expect(calendarSyncLabel({ status: 'CONFIRMED', calendarSyncStatus: 'SYNCED', invitePatient: false })).toBe(
      'Dans l’agenda',
    );
    expect(calendarSyncLabel({ status: 'CANCELLED', calendarSyncStatus: 'SYNCED', invitePatient: true })).toBe(
      'Retiré de l’agenda, patient prévenu',
    );
    expect(calendarSyncLabel({ status: 'SCHEDULED', calendarSyncStatus: 'PENDING' })).toMatch(/quelques minutes/);
    expect(calendarSyncLabel({ status: 'SCHEDULED', calendarSyncStatus: 'FAILED' })).toMatch(/Paramètres/);
  });
});
