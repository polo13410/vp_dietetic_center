import { beforeEach, describe, expect, it, vi } from 'vitest';

import { gaxiosError } from '../../test/gaxios-error';
import { mockPrisma } from '../../test/setup';

import { CalendarSyncService } from './calendar-sync.service';
import { eventIdFor } from './event-mapper';

const APPT_ID = '6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f';
const EVENT_ID = eventIdFor(APPT_ID);
const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

const appointment = (overrides: object = {}) => ({
  id: APPT_ID,
  practitionerId: 'val',
  startAt: new Date('2026-12-03T09:00:00Z'),
  endAt: new Date('2026-12-03T10:00:00Z'),
  type: 'IN_PERSON',
  status: 'SCHEDULED',
  invitePatient: true,
  googleEventId: null as string | null,
  googleEventOwnerId: null as string | null,
  calendarSyncAttempts: 0,
  patient: { firstName: 'Martine', lastName: 'Roux', email: 'martine@example.fr' },
  practitioner: { firstName: 'Valérie', lastName: 'Dupont' },
  practice: null,
  ...overrides,
});

const googleError = (status: number, error?: string) =>
  Object.assign(new Error(error ?? `HTTP ${status}`), { response: { status, data: error ? { error } : {} } });

const client = { request: vi.fn() };
const otherClient = { request: vi.fn() };
const connections = {
  authorizedClient: vi.fn(),
  markRevoked: vi.fn(),
  isConnected: vi.fn(),
};

/** The data of the last write of the sync result. */
const saved = () => mockPrisma.appointment.update.mock.calls.at(-1)?.[0].data;
const calls = (c = client) => c.request.mock.calls.map(([req]) => `${req.method} ${req.url.replace(EVENTS, '')}`);

describe('CalendarSyncService', () => {
  let service: CalendarSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    client.request.mockReset().mockResolvedValue({ data: {} });
    otherClient.request.mockReset().mockResolvedValue({ data: {} });
    service = new CalendarSyncService(mockPrisma as any, connections as any);
    connections.authorizedClient.mockImplementation(async (userId: string) =>
      userId === 'val' ? { client, calendarId: 'primary' } : { client: otherClient, calendarId: 'primary' },
    );
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment());
  });

  it('creates the event and sends the invitation', async () => {
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    const [request] = client.request.mock.calls[0];
    expect(request).toMatchObject({ url: EVENTS, method: 'POST', params: { sendUpdates: 'all' } });
    expect(request.data).toMatchObject({ id: EVENT_ID, attendees: [{ email: 'martine@example.fr' }] });
    expect(saved()).toMatchObject({
      calendarSyncStatus: 'SYNCED',
      googleEventId: EVENT_ID,
      googleEventOwnerId: 'val',
      calendarSyncAttempts: 0,
      calendarSyncError: null,
    });
  });

  it('sends nothing to the patient when silent', async () => {
    await service.sync(APPT_ID, { silent: true });
    expect(client.request.mock.calls[0][0].params).toEqual({ sendUpdates: 'none' });
  });

  it('updates an existing event', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'val' }));
    await service.sync(APPT_ID);
    expect(calls()).toEqual([`PATCH /${EVENT_ID}`]);
  });

  it('creates it again when it was deleted by hand in Google', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'val' }));
    client.request.mockRejectedValueOnce(googleError(410));
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    expect(calls()).toEqual([`PATCH /${EVENT_ID}`, 'POST ']);
  });

  it('updates instead when the event is already there (retry after a lost answer, or cancelled then back)', async () => {
    client.request.mockRejectedValueOnce(googleError(409));
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    expect(calls()).toEqual(['POST ', `PATCH /${EVENT_ID}`]);
    expect(client.request.mock.calls[1][0].data.status).toBe('confirmed');
  });

  it('deletes the event of a cancelled appointment, which tells the patient', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(
      appointment({ status: 'CANCELLED', googleEventId: EVENT_ID, googleEventOwnerId: 'val' }),
    );
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    expect(client.request.mock.calls[0][0]).toMatchObject({ method: 'DELETE', params: { sendUpdates: 'all' } });
    expect(saved()).toMatchObject({ googleEventId: null, googleEventOwnerId: null });
  });

  it('is fine with a cancelled appointment whose event is already gone', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(
      appointment({ status: 'CANCELLED', googleEventId: EVENT_ID, googleEventOwnerId: 'val' }),
    );
    client.request.mockRejectedValueOnce(googleError(404));
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
  });

  it('moves the event to the calendar of the new practitioner', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'jeanne' }));
    await service.sync(APPT_ID);
    expect(calls(otherClient)).toEqual([`DELETE /${EVENT_ID}`]);
    expect(calls()).toEqual(['POST ']);
    expect(saved()).toMatchObject({ googleEventOwnerId: 'val' });
  });

  it('gives the event the colour she picked', async () => {
    connections.authorizedClient.mockResolvedValue({ client, calendarId: 'primary', colorId: '7' });
    await service.sync(APPT_ID);
    expect(client.request.mock.calls[0][0].data).toMatchObject({ colorId: '7' });
  });

  it('moves an event still in another calendar to her main one, silently when resent from the settings', async () => {
    const CABINET = 'cabinet@group.calendar.google.com';
    mockPrisma.appointment.findUnique.mockResolvedValue(
      appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'val', googleCalendarId: CABINET }),
    );
    expect(await service.sync(APPT_ID, { silent: true })).toBe('SYNCED');
    const [move, patch] = client.request.mock.calls.map(([req]) => req);
    expect(move).toMatchObject({
      url: `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CABINET)}/events/${EVENT_ID}/move`,
      method: 'POST',
      params: { destination: 'primary', sendUpdates: 'none' },
    });
    expect(patch).toMatchObject({ url: `${EVENTS}/${EVENT_ID}`, method: 'PATCH', params: { sendUpdates: 'none' } });
    expect(client.request).toHaveBeenCalledTimes(2);
    expect(saved()).toMatchObject({ googleCalendarId: 'primary' });
  });

  it('deletes a cancelled event in the calendar it is in', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(
      appointment({ status: 'CANCELLED', googleEventId: EVENT_ID, googleEventOwnerId: 'val', googleCalendarId: 'cabinet' }),
    );
    await service.sync(APPT_ID);
    expect(client.request.mock.calls[0][0]).toMatchObject({
      url: `https://www.googleapis.com/calendar/v3/calendars/cabinet/events/${EVENT_ID}`,
      method: 'DELETE',
    });
    expect(saved()).toMatchObject({ googleEventId: null, googleCalendarId: null });
  });

  it('moves on when the previous practitioner withdrew her access', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'jeanne' }));
    otherClient.request.mockRejectedValueOnce(googleError(400, 'invalid_grant'));
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    expect(connections.markRevoked).toHaveBeenCalledWith('jeanne');
    expect(connections.markRevoked).not.toHaveBeenCalledWith('val');
  });

  it('does nothing for a practitioner who has not connected her calendar', async () => {
    connections.authorizedClient.mockResolvedValue(null);
    expect(await service.sync(APPT_ID)).toBe('NONE');
    expect(client.request).not.toHaveBeenCalled();
  });

  it('fails without calling Google when her access was withdrawn', async () => {
    connections.authorizedClient.mockResolvedValue('revoked');
    expect(await service.sync(APPT_ID)).toBe('FAILED');
    expect(saved()).toMatchObject({ calendarSyncError: 'Accès à Google Agenda retiré' });
  });

  it('marks her access withdrawn when Google refuses the token', async () => {
    client.request.mockRejectedValueOnce(googleError(400, 'invalid_grant'));
    expect(await service.sync(APPT_ID)).toBe('FAILED');
    expect(connections.markRevoked).toHaveBeenCalledWith('val');
  });

  it('reads the status and the withdrawn token of a real gaxios error', async () => {
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'val' }));
    client.request.mockRejectedValueOnce(await gaxiosError(410));
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    expect(calls()).toEqual([`PATCH /${EVENT_ID}`, 'POST ']);

    client.request.mockRejectedValueOnce(await gaxiosError(400, { error: 'invalid_grant' }));
    expect(await service.sync(APPT_ID)).toBe('FAILED');
    expect(connections.markRevoked).toHaveBeenCalledWith('val');
  });

  it('keeps it pending when Google is unavailable, for her to send again', async () => {
    client.request.mockRejectedValueOnce(googleError(503));
    expect(await service.sync(APPT_ID)).toBe('PENDING');
    expect(saved()).toEqual({ calendarSyncStatus: 'PENDING', calendarSyncAttempts: 1, calendarSyncError: 'Google : 503' });

    // However many tries: never given up, she can always send it again
    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ calendarSyncAttempts: 20 }));
    client.request.mockRejectedValueOnce(new Error('ECONNRESET'));
    expect(await service.sync(APPT_ID)).toBe('PENDING');
    expect(saved()).toMatchObject({ calendarSyncError: 'Google : injoignable' });
  });

  describe('syncNow', () => {
    it('never fails the appointment request', async () => {
      mockPrisma.appointment.findUnique.mockRejectedValue(new Error('database down'));
      expect(await service.syncNow(APPT_ID)).toBe('PENDING');
    });

    it('answers PENDING when Google is too slow', async () => {
      vi.useFakeTimers();
      client.request.mockReturnValue(new Promise(() => {}));
      const status = service.syncNow(APPT_ID);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await status).toBe('PENDING');
      vi.useRealTimers();
    });
  });

  it('applies to a connected practitioner, or to an appointment that already has an event', async () => {
    connections.isConnected.mockResolvedValue(false);
    expect(await service.appliesTo('val')).toBe(false);
    expect(await service.appliesTo('val', EVENT_ID)).toBe(true);
    connections.isConnected.mockResolvedValue(true);
    expect(await service.appliesTo('val')).toBe(true);
  });

  describe('resyncMine', () => {
    const now = new Date('2026-12-01T12:00:00Z');

    it('sends her pending ones as saved, then her upcoming ones never sent, without e-mails', async () => {
      mockPrisma.appointment.findMany.mockResolvedValueOnce([{ id: 'pending' }]).mockResolvedValueOnce([{ id: 'old' }]);
      const sync = vi.spyOn(service, 'sync').mockResolvedValue('SYNCED');

      expect(await service.resyncMine('val', { now })).toEqual({ sent: 2, pending: 0 });
      expect(mockPrisma.appointment.findMany.mock.calls[0][0].where).toEqual({
        practitionerId: 'val',
        calendarSyncStatus: 'PENDING',
      });
      expect(mockPrisma.appointment.findMany.mock.calls[1][0].where).toEqual({
        practitionerId: 'val',
        startAt: { gte: now },
        status: { not: 'CANCELLED' },
        googleEventId: null,
        calendarSyncStatus: { not: 'PENDING' },
      });
      expect(sync.mock.calls).toEqual([
        ['pending', { silent: false }],
        ['old', { silent: true }],
      ]);
    });

    it('stops at the first refusal and counts the rest as not sent', async () => {
      mockPrisma.appointment.findMany.mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]).mockResolvedValueOnce([{ id: 'c' }]);
      const sync = vi.spyOn(service, 'sync').mockResolvedValueOnce('SYNCED').mockResolvedValueOnce('FAILED');
      expect(await service.resyncMine('val', { now })).toEqual({ sent: 1, pending: 2 });
      expect(sync).toHaveBeenCalledTimes(2);
    });

    it('moves her events still in another calendar to her main one without e-mails', async () => {
      mockPrisma.appointment.findMany
        .mockResolvedValueOnce([
          { id: 'in-cabinet', googleCalendarId: 'cabinet@group.calendar.google.com', googleEventOwnerId: 'val' },
          { id: 'in-primary', googleCalendarId: 'primary', googleEventOwnerId: 'val' },
          // Moved from a colleague: her own calendar is not this one, the patient is invited anew
          { id: 'from-jeanne', googleCalendarId: 'cabinet@group.calendar.google.com', googleEventOwnerId: 'jeanne' },
        ])
        .mockResolvedValueOnce([]);
      const sync = vi.spyOn(service, 'sync').mockResolvedValue('SYNCED');
      expect(await service.resyncMine('val', { now })).toEqual({ sent: 3, pending: 0 });
      expect(sync.mock.calls).toEqual([
        ['in-cabinet', { silent: true }],
        ['in-primary', { silent: false }],
        ['from-jeanne', { silent: false }],
      ]);
    });

    it('needs a connected calendar', async () => {
      connections.authorizedClient.mockResolvedValue('revoked');
      await expect(service.resyncMine('val', { now })).rejects.toThrow('Connectez');
      connections.authorizedClient.mockResolvedValue(null);
      await expect(service.resyncMine('val', { now })).rejects.toThrow('Connectez');
      expect(mockPrisma.appointment.findMany).not.toHaveBeenCalled();
    });
  });

  describe('deleteEventSilently (permanent deletion of a patient)', () => {
    const event = { ownerId: 'val', calendarId: null, eventId: EVENT_ID };

    it('deletes the event without any e-mail, from the calendar holding it', async () => {
      await expect(service.deleteEventSilently(event)).resolves.toBe(true);
      expect(client.request).toHaveBeenCalledWith({
        url: `${EVENTS}/${EVENT_ID}`,
        method: 'DELETE',
        params: { sendUpdates: 'none' },
      });

      await service.deleteEventSilently({ ownerId: 'jeanne', calendarId: 'cabinet@group', eventId: EVENT_ID });
      expect(otherClient.request.mock.calls[0][0].url).toBe(
        `https://www.googleapis.com/calendar/v3/calendars/cabinet%40group/events/${EVENT_ID}`,
      );
    });

    it('is fine with an event already gone', async () => {
      client.request.mockRejectedValueOnce(googleError(410));
      await expect(service.deleteEventSilently(event)).resolves.toBe(true);
    });

    it('answers false when her calendar cannot be reached', async () => {
      connections.authorizedClient.mockResolvedValueOnce(null).mockResolvedValueOnce('revoked');
      await expect(service.deleteEventSilently(event)).resolves.toBe(false);
      await expect(service.deleteEventSilently(event)).resolves.toBe(false);

      client.request.mockRejectedValueOnce(googleError(400, 'invalid_grant'));
      await expect(service.deleteEventSilently(event)).resolves.toBe(false);
      expect(connections.markRevoked).toHaveBeenCalledWith('val');
    });

    it('throws when Google fails, to try again', async () => {
      client.request.mockRejectedValueOnce(googleError(503));
      await expect(service.deleteEventSilently(event)).rejects.toThrow();
    });
  });
});
