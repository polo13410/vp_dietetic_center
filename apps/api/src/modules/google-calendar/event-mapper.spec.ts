import { describe, expect, it } from 'vitest';

import { EventSource, eventIdFor, invitesPatient, toCalendarEvent } from './event-mapper';

const source: EventSource = {
  id: '6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f',
  startAt: new Date('2026-12-03T09:00:00Z'),
  endAt: new Date('2026-12-03T10:00:00Z'),
  type: 'IN_PERSON',
  invitePatient: true,
  patient: { firstName: 'Martine', lastName: 'Roux', email: 'martine@example.fr' },
  practitioner: { firstName: 'Valérie', lastName: 'Dupont' },
  practice: {
    name: 'Cabinet des Oliviers',
    address: '12 rue des Oliviers',
    zipCode: '13100',
    city: 'Aix-en-Provence',
    phone: '04 42 00 00 00',
  },
};

describe('toCalendarEvent', () => {
  it('invites the patient to an in-person appointment at the practice', () => {
    expect(toCalendarEvent(source)).toEqual({
      id: 'vp6f1c2d3e4b5a4c6d8e7f9a0b1c2d3e4f',
      status: 'confirmed',
      summary: 'Consultation - Valérie Dupont - Martine Roux',
      description:
        'Rendez-vous au cabinet avec Valérie Dupont.\nTéléphone du cabinet : 04 42 00 00 00\n' +
        'Pour déplacer ou annuler ce rendez-vous, contactez le cabinet.',
      location: '12 rue des Oliviers, 13100 Aix-en-Provence',
      start: { dateTime: '2026-12-03T09:00:00.000Z', timeZone: 'Europe/Paris' },
      end: { dateTime: '2026-12-03T10:00:00.000Z', timeZone: 'Europe/Paris' },
      attendees: [{ email: 'martine@example.fr', displayName: 'Martine Roux' }],
      guestsCanModify: false,
      guestsCanInviteOthers: false,
      guestsCanSeeOtherGuests: false,
      extendedProperties: { private: { appointmentId: source.id } },
    });
  });

  it('keeps the same title when only the practitioner sees the event', () => {
    const event = toCalendarEvent({ ...source, invitePatient: false });
    expect(event.summary).toBe('Consultation - Valérie Dupont - Martine Roux');
    expect(event.attendees).toEqual([]);
    expect(event.description).not.toContain('contactez');
  });

  it('cannot invite a patient without an e-mail', () => {
    const noEmail = { ...source, patient: { ...source.patient, email: null } };
    expect(invitesPatient(noEmail)).toBe(false);
    expect(toCalendarEvent(noEmail).attendees).toEqual([]);
  });

  it('gives no place for a video or phone appointment', () => {
    const video = toCalendarEvent({ ...source, type: 'VIDEO' });
    expect(video.location).toBeUndefined();
    expect(video.description).toContain('Rendez-vous en visio');
    expect(toCalendarEvent({ ...source, type: 'PHONE', practice: null }).description).toBe(
      'Rendez-vous par téléphone avec Valérie Dupont.\nPour déplacer ou annuler ce rendez-vous, contactez le cabinet.',
    );
  });

  it('gives the address without the practice name (her own label), only the parts that are known', () => {
    const event = toCalendarEvent({ ...source, practice: { ...source.practice!, address: null, zipCode: null } });
    expect(event.location).toBe('Aix-en-Provence');
    const noAddress = { ...source.practice!, address: null, zipCode: null, city: null };
    expect(toCalendarEvent({ ...source, practice: noAddress }).location).toBeUndefined();
  });

  it('gives the colour she picked, none for her calendar’s own', () => {
    expect(toCalendarEvent(source, { colorId: '5' }).colorId).toBe('5');
    expect(toCalendarEvent(source, { colorId: null })).not.toHaveProperty('colorId');
    expect(toCalendarEvent(source)).not.toHaveProperty('colorId');
  });

  it('gives a valid Google event id (base32hex, 5 to 1024 characters)', () => {
    expect(eventIdFor(source.id)).toMatch(/^[0-9a-v]{5,1024}$/);
    expect(eventIdFor(source.id.toUpperCase())).toBe(eventIdFor(source.id));
  });
});
