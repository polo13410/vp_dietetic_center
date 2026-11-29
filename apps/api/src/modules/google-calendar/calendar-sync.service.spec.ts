import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { CalendarSyncService, MAX_ATTEMPTS, retryDelayMinutes } from './calendar-sync.service';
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

  it('moves the event to the calendar she picked since, without e-mails', async () => {
    connections.authorizedClient.mockResolvedValue({ client, calendarId: 'cabinet' });
    mockPrisma.appointment.findUnique.mockResolvedValue(
      appointment({ googleEventId: EVENT_ID, googleEventOwnerId: 'val', googleCalendarId: 'primary' }),
    );
    expect(await service.sync(APPT_ID)).toBe('SYNCED');
    const [move, patch] = client.request.mock.calls.map(([req]) => req);
    expect(move).toMatchObject({
      url: `${EVENTS}/${EVENT_ID}/move`,
      method: 'POST',
      params: { destination: 'cabinet', sendUpdates: 'none' },
    });
    expect(patch.url).toContain('/calendars/cabinet/events/');
    expect(saved()).toMatchObject({ googleCalendarId: 'cabinet' });
  });

  it('deletes a cancelled event in the calendar it is in', async () => {
    connections.authorizedClient.mockResolvedValue({ client, calendarId: 'cabinet' });
    mockPrisma.appointment.findUnique.mockResolvedValue(
      appointment({ status: 'CANCELLED', googleEventId: EVENT_ID, googleEventOwnerId: 'val', googleCalendarId: 'primary' }),
    );
    await service.sync(APPT_ID);
    expect(calls()).toEqual([`DELETE /${EVENT_ID}`]);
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

  it('keeps it for later when Google is unavailable, and gives up after a few tries', async () => {
    client.request.mockRejectedValueOnce(googleError(503));
    expect(await service.sync(APPT_ID)).toBe('PENDING');
    expect(saved()).toEqual({ calendarSyncStatus: 'PENDING', calendarSyncAttempts: 1, calendarSyncError: 'Google : 503' });

    mockPrisma.appointment.findUnique.mockResolvedValue(appointment({ calendarSyncAttempts: MAX_ATTEMPTS - 1 }));
    client.request.mockRejectedValueOnce(new Error('ECONNRESET'));
    expect(await service.sync(APPT_ID)).toBe('FAILED');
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

  describe('retry job', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

    it('waits longer after each try, at most 6 hours', () => {
      expect([0, 1, 2, 3, 10].map(retryDelayMinutes)).toEqual([1, 2, 4, 8, 360]);
    });

    it('sends again only the appointments whose wait is over', async () => {
      mockPrisma.appointment.findMany.mockResolvedValue([
        { id: 'due', updatedAt: minutesAgo(5), calendarSyncAttempts: 2 },
        { id: 'too-soon', updatedAt: minutesAgo(3), calendarSyncAttempts: 2 },
        // Still in an appointment request: not before a minute
        { id: 'just-saved', updatedAt: minutesAgo(0), calendarSyncAttempts: 0 },
      ]);
      const sync = vi.spyOn(service, 'sync').mockResolvedValue('SYNCED');
      expect(await service.retryPending(now)).toEqual({ sent: 1, pending: 0, failed: 0 });
      expect(sync).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledWith('due');
      expect(mockPrisma.appointment.findMany.mock.calls[0][0].where).toEqual({ calendarSyncStatus: 'PENDING' });
    });

    it('counts what is still pending or given up', async () => {
      mockPrisma.appointment.findMany.mockResolvedValue([
        { id: 'a', updatedAt: minutesAgo(60), calendarSyncAttempts: 1 },
        { id: 'b', updatedAt: minutesAgo(60), calendarSyncAttempts: 1 },
      ]);
      vi.spyOn(service, 'sync').mockResolvedValueOnce('PENDING').mockResolvedValueOnce('FAILED');
      expect(await service.retryPending(now)).toEqual({ sent: 0, pending: 1, failed: 1 });
    });
  });

  describe('backfill', () => {
    const now = new Date('2026-12-01T12:00:00Z');

    it('adds her upcoming appointments without any e-mail to the patients', async () => {
      mockPrisma.appointment.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
      const sync = vi.spyOn(service, 'sync').mockResolvedValue('SYNCED');

      expect(await service.backfill('val', now)).toEqual({ added: 2, pending: 0 });
      expect(mockPrisma.appointment.findMany.mock.calls[0][0].where).toEqual({
        practitionerId: 'val',
        startAt: { gte: now },
        status: { not: 'CANCELLED' },
        googleEventId: null,
      });
      expect(mockPrisma.appointment.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['a', 'b'] } },
        data: { calendarSyncStatus: 'PENDING', calendarSyncAttempts: 0 },
      });
      expect(sync).toHaveBeenCalledWith('a', { silent: true });
      expect(sync).toHaveBeenCalledWith('b', { silent: true });
    });

    it('stops at the first refusal and leaves the rest to the retry job', async () => {
      mockPrisma.appointment.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
      const sync = vi.spyOn(service, 'sync').mockResolvedValueOnce('SYNCED').mockResolvedValueOnce('FAILED');
      expect(await service.backfill('val', now)).toEqual({ added: 1, pending: 2 });
      expect(sync).toHaveBeenCalledTimes(2);
    });

    it('needs a connected calendar', async () => {
      connections.authorizedClient.mockResolvedValue('revoked');
      await expect(service.backfill('val', now)).rejects.toThrow('Connectez');
      connections.authorizedClient.mockResolvedValue(null);
      await expect(service.backfill('val', now)).rejects.toThrow('Connectez');
      expect(mockPrisma.appointment.updateMany).not.toHaveBeenCalled();
    });
  });
});
