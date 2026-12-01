import { randomBytes } from 'crypto';

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { CALENDAR_LIST_SCOPE, CALENDAR_SCOPE, CalendarConnectionService } from './connection.service';
import { decryptToken, encryptToken } from './token-crypto';

const tokenKey = randomBytes(32);
const settings = { enabled: true, clientSecret: 'secret', tokenKey };

function configWith(googleCalendar: object) {
  return { get: vi.fn((key: string) => (key === 'googleCalendar' ? googleCalendar : 'client-id')) };
}

const google = {
  getToken: vi.fn(),
  verifyIdToken: vi.fn(),
  revokeToken: vi.fn(),
  setCredentials: vi.fn(),
  request: vi.fn(),
};

const grant = (overrides: object = {}) => ({
  tokens: { id_token: 'id-token', refresh_token: 'refresh-1', scope: `openid email ${CALENDAR_SCOPE}`, ...overrides },
});
const signedInAs = (email: string) => ({ getPayload: () => ({ email }) });

const connection = {
  id: 'conn-1',
  userId: 'user-1',
  googleEmail: 'valerie@gmail.com',
  inviteByDefault: false,
  revokedAt: null as Date | null,
  refreshTokenEncrypted: encryptToken('refresh-1', tokenKey),
  calendarId: 'primary',
  scopes: [CALENDAR_SCOPE, CALENDAR_LIST_SCOPE],
};

describe('CalendarConnectionService', () => {
  let service: CalendarConnectionService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new CalendarConnectionService(mockPrisma as any, configWith(settings) as any);
    vi.spyOn(service, 'createClient').mockReturnValue(google as any);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ email: 'Valerie@gmail.com' });
    mockPrisma.googleCalendarConnection.findUnique.mockResolvedValue(null);
    mockPrisma.googleCalendarConnection.upsert.mockResolvedValue({ id: 'conn-1' });
    google.getToken.mockResolvedValue(grant());
    google.verifyIdToken.mockResolvedValue(signedInAs('valerie@gmail.com'));
  });

  describe('status', () => {
    it('says the sync is off without reading the database', async () => {
      service = new CalendarConnectionService(mockPrisma as any, configWith({ enabled: false }) as any);
      expect(await service.status('user-1')).toEqual({
        enabled: false,
        connected: false,
        googleEmail: null,
        inviteByDefault: true,
        revoked: false,
        calendarId: null,
        canChooseCalendar: false,
        pendingCount: 0,
      });
      expect(mockPrisma.googleCalendarConnection.findUnique).not.toHaveBeenCalled();
    });

    it('gives her account, whether the access was withdrawn and what is not sent yet', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValue({ ...connection, revokedAt: new Date() });
      mockPrisma.appointment.count.mockResolvedValue(2);
      expect(await service.status('user-1')).toEqual({
        enabled: true,
        connected: true,
        googleEmail: 'valerie@gmail.com',
        inviteByDefault: false,
        revoked: true,
        calendarId: 'primary',
        canChooseCalendar: true,
        pendingCount: 2,
      });
      expect(mockPrisma.appointment.count).toHaveBeenCalledWith({
        where: { practitionerId: 'user-1', calendarSyncStatus: 'PENDING' },
      });
    });
  });

  describe('connect', () => {
    it('keeps her refresh token, encrypted, for the account she signs in with', async () => {
      await service.connect('user-1', 'code-1');

      expect(google.getToken).toHaveBeenCalledWith('code-1');
      expect(google.verifyIdToken).toHaveBeenCalledWith({ idToken: 'id-token', audience: 'client-id' });
      const { where, create, update } = mockPrisma.googleCalendarConnection.upsert.mock.calls[0][0];
      expect(where).toEqual({ userId: 'user-1' });
      expect(create).toMatchObject({
        userId: 'user-1',
        googleEmail: 'valerie@gmail.com',
        scopes: ['openid', 'email', CALENDAR_SCOPE],
        revokedAt: null,
      });
      expect(create.refreshTokenEncrypted).not.toContain('refresh-1');
      expect(decryptToken(create.refreshTokenEncrypted, tokenKey)).toBe('refresh-1');
      // Connecting again after a withdrawal clears it
      expect(update).toMatchObject({ revokedAt: null });
    });

    it('sends again her upcoming appointments that failed', async () => {
      await service.connect('user-1', 'code-1');
      const { where, data } = mockPrisma.appointment.updateMany.mock.calls[0][0];
      expect(where).toMatchObject({ practitionerId: 'user-1', calendarSyncStatus: 'FAILED', startAt: { gte: expect.any(Date) } });
      expect(data).toEqual({ calendarSyncStatus: 'PENDING', calendarSyncAttempts: 0, calendarSyncError: null });
    });

    it('refuses another Google account than hers', async () => {
      google.verifyIdToken.mockResolvedValue(signedInAs('perso@gmail.com'));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow('Valerie@gmail.com');
      expect(mockPrisma.googleCalendarConnection.upsert).not.toHaveBeenCalled();
    });

    it('refuses a consent without the calendar', async () => {
      google.getToken.mockResolvedValue(grant({ scope: 'openid email' }));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow('Google Agenda');
    });

    it('refuses a consent without a refresh token', async () => {
      google.getToken.mockResolvedValue(grant({ refresh_token: undefined }));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow('accès durable');
    });

    it('turns a bad code or identity into a refused connection, not a server error', async () => {
      google.getToken.mockRejectedValue(new Error('invalid_grant'));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow(BadRequestException);

      google.getToken.mockResolvedValue(grant({ id_token: undefined }));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow(BadRequestException);

      google.getToken.mockResolvedValue(grant());
      google.verifyIdToken.mockRejectedValue(new Error('Wrong recipient'));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow(BadRequestException);
    });

    it('refuses while the sync is off', async () => {
      service = new CalendarConnectionService(mockPrisma as any, configWith({ enabled: false }) as any);
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow("n'est pas activée");
    });
  });

  describe('updateSettings', () => {
    it('changes whether the patient is invited by default', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValue(connection);
      await service.updateSettings('user-1', { inviteByDefault: true });
      expect(mockPrisma.googleCalendarConnection.update).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { inviteByDefault: true },
      });
    });

    it('needs a connected calendar', async () => {
      await expect(service.updateSettings('user-1', { inviteByDefault: true })).rejects.toThrow(NotFoundException);
    });
  });

  describe('calendars', () => {
    const calendars = {
      items: [
        { id: 'cabinet@group.calendar.google.com', summary: 'Cabinet', backgroundColor: '#16a765' },
        { id: 'valerie@gmail.com', summary: 'valerie@gmail.com', summaryOverride: 'Perso', primary: true },
      ],
    };

    beforeEach(() => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValue(connection);
      google.request.mockResolvedValue({ data: calendars });
    });

    it('lists those she can write to, her main one first as « primary »', async () => {
      expect(await service.listCalendars('user-1')).toEqual([
        { id: 'primary', name: 'Perso', primary: true, color: null },
        { id: 'cabinet@group.calendar.google.com', name: 'Cabinet', primary: false, color: '#16a765' },
      ]);
      expect(google.request.mock.calls[0][0]).toMatchObject({ params: { minAccessRole: 'writer' } });
    });

    it('asks to connect again when the list access was not given', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValue({ ...connection, scopes: [CALENDAR_SCOPE] });
      await expect(service.listCalendars('user-1')).rejects.toThrow('Reconnectez Google Agenda');
      expect(google.request).not.toHaveBeenCalled();
    });

    it('moves her upcoming events to the calendar she picks', async () => {
      await service.updateSettings('user-1', { calendarId: 'cabinet@group.calendar.google.com' });
      expect(mockPrisma.googleCalendarConnection.update).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { calendarId: 'cabinet@group.calendar.google.com' },
      });
      const { where, data } = mockPrisma.appointment.updateMany.mock.calls[0][0];
      expect(where).toMatchObject({ practitionerId: 'user-1', googleEventId: { not: null }, startAt: { gte: expect.any(Date) } });
      expect(data).toMatchObject({ calendarSyncStatus: 'PENDING', calendarSyncAttempts: 0 });
    });

    it('refuses a calendar she cannot write to, and moves nothing for the same one', async () => {
      await expect(service.updateSettings('user-1', { calendarId: 'someone-else@gmail.com' })).rejects.toThrow(
        "Cet agenda n'existe pas",
      );
      await service.updateSettings('user-1', { calendarId: 'primary' });
      expect(google.request).toHaveBeenCalledTimes(1);
      expect(mockPrisma.appointment.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('bookingSettings', () => {
    it('offers the invitation only with a working calendar', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValueOnce(connection);
      expect(await service.bookingSettings('user-1')).toEqual({ inviteByDefault: false });
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValueOnce({ ...connection, revokedAt: new Date() });
      expect(await service.bookingSettings('user-1')).toBeNull();
      expect(await service.bookingSettings('user-1')).toBeNull();
    });
  });

  describe('disconnect', () => {
    it('withdraws the access at Google, then forgets the token', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValueOnce(connection);
      expect(await service.disconnect('user-1')).toMatchObject({ id: 'conn-1', connected: false });
      expect(google.revokeToken).toHaveBeenCalledWith('refresh-1');
      expect(mockPrisma.googleCalendarConnection.delete).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    });

    it('forgets the token even when Google refuses the revocation', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValueOnce(connection);
      google.revokeToken.mockRejectedValue(new Error('invalid_token'));
      await service.disconnect('user-1');
      expect(mockPrisma.googleCalendarConnection.delete).toHaveBeenCalled();
    });

    it('does not call Google for an access already withdrawn', async () => {
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValueOnce({ ...connection, revokedAt: new Date() });
      await service.disconnect('user-1');
      expect(google.revokeToken).not.toHaveBeenCalled();
      expect(mockPrisma.googleCalendarConnection.delete).toHaveBeenCalled();
    });

    it('does nothing when not connected', async () => {
      expect(await service.disconnect('user-1')).toMatchObject({ id: null, connected: false });
      expect(mockPrisma.googleCalendarConnection.delete).not.toHaveBeenCalled();
    });
  });
});
