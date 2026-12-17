import { randomBytes } from 'crypto';

import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockPrisma } from '../../test/setup';

import { MAIL_SCOPE, MailConnectionService } from './mail-connection.service';
import { decryptToken, encryptToken } from './token-crypto';

const tokenKey = randomBytes(32);
const settings = { enabled: true, clientSecret: 'secret', tokenKey };

function configWith(googleCalendar: object) {
  return { get: vi.fn((key: string) => (key === 'googleCalendar' ? googleCalendar : 'client-id')) };
}

const google = { getToken: vi.fn(), verifyIdToken: vi.fn(), revokeToken: vi.fn(), setCredentials: vi.fn() };

const grant = (overrides: object = {}) => ({
  tokens: { id_token: 'id-token', refresh_token: 'refresh-1', scope: `openid email ${MAIL_SCOPE}`, ...overrides },
});
const signedInAs = (email: string) => ({ getPayload: () => ({ email }) });

const connection = {
  id: 'mail-1',
  userId: 'user-1',
  googleEmail: 'valerie@gmail.com',
  revokedAt: null as Date | null,
  refreshTokenEncrypted: encryptToken('refresh-1', tokenKey),
};

describe('MailConnectionService', () => {
  let service: MailConnectionService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.googleMailConnection.findUnique.mockResolvedValue(null);
    mockPrisma.googleCalendarConnection.findUnique.mockResolvedValue(null);
    service = new MailConnectionService(mockPrisma as any, configWith(settings) as any);
    vi.spyOn(service, 'createClient').mockReturnValue(google as any);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ email: 'Valerie@gmail.com' });
    google.getToken.mockResolvedValue(grant());
    google.verifyIdToken.mockResolvedValue(signedInAs('valerie@gmail.com'));
    google.revokeToken.mockResolvedValue(undefined);
    mockPrisma.googleMailConnection.upsert.mockResolvedValue(connection);
  });

  describe('status', () => {
    it('says the sending is off without reading the database', async () => {
      service = new MailConnectionService(mockPrisma as any, configWith({ enabled: false }) as any);
      expect(await service.status('user-1')).toEqual({ enabled: false, connected: false, googleEmail: null, revoked: false });
      expect(mockPrisma.googleMailConnection.findUnique).not.toHaveBeenCalled();
    });

    it('gives her account and whether the access was withdrawn', async () => {
      mockPrisma.googleMailConnection.findUnique.mockResolvedValue({ ...connection, revokedAt: new Date() });
      expect(await service.status('user-1')).toEqual({
        enabled: true,
        connected: true,
        googleEmail: 'valerie@gmail.com',
        revoked: true,
      });
    });
  });

  describe('connect', () => {
    it('keeps her refresh token, encrypted, for the account she signs in with', async () => {
      await service.connect('user-1', 'code-1');
      const { create } = mockPrisma.googleMailConnection.upsert.mock.calls[0][0];
      expect(create).toMatchObject({ userId: 'user-1', googleEmail: 'valerie@gmail.com', revokedAt: null });
      expect(decryptToken(create.refreshTokenEncrypted, tokenKey)).toBe('refresh-1');
    });

    it('refuses another Google account than hers', async () => {
      google.verifyIdToken.mockResolvedValue(signedInAs('other@gmail.com'));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow(/Valerie@gmail.com/);
      expect(mockPrisma.googleMailConnection.upsert).not.toHaveBeenCalled();
    });

    it('refuses a consent without the sending', async () => {
      google.getToken.mockResolvedValue(grant({ scope: 'openid email' }));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow(/Gmail/);
    });

    it('refuses a consent without a refresh token', async () => {
      google.getToken.mockResolvedValue(grant({ refresh_token: undefined }));
      await expect(service.connect('user-1', 'code-1')).rejects.toThrow(/myaccount.google.com/);
    });

    it('turns a bad code into a refused connection', async () => {
      google.getToken.mockRejectedValue(new Error('invalid_grant'));
      await expect(service.connect('user-1', 'code-1')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses while the sending is off', async () => {
      service = new MailConnectionService(mockPrisma as any, configWith({ enabled: false }) as any);
      await expect(service.connect('user-1', 'code-1')).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('disconnect', () => {
    it('withdraws the access at Google when the calendar does not use it', async () => {
      mockPrisma.googleMailConnection.findUnique.mockResolvedValueOnce(connection);
      expect(await service.disconnect('user-1')).toMatchObject({ id: 'mail-1', connected: false });
      expect(google.revokeToken).toHaveBeenCalledWith('refresh-1');
      expect(mockPrisma.googleMailConnection.delete).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    });

    it('only forgets the token while the calendar still uses the access', async () => {
      mockPrisma.googleMailConnection.findUnique.mockResolvedValueOnce(connection);
      mockPrisma.googleCalendarConnection.findUnique.mockResolvedValueOnce({ id: 'conn-1' });
      await service.disconnect('user-1');
      expect(google.revokeToken).not.toHaveBeenCalled();
      expect(mockPrisma.googleMailConnection.delete).toHaveBeenCalled();
    });

    it('forgets the token even when Google refuses the revocation', async () => {
      mockPrisma.googleMailConnection.findUnique.mockResolvedValueOnce(connection);
      google.revokeToken.mockRejectedValue(new Error('invalid_token'));
      await service.disconnect('user-1');
      expect(mockPrisma.googleMailConnection.delete).toHaveBeenCalled();
    });

    it('does nothing when not connected', async () => {
      expect(await service.disconnect('user-1')).toMatchObject({ id: null, connected: false });
      expect(mockPrisma.googleMailConnection.delete).not.toHaveBeenCalled();
    });
  });

  describe('authorizedClient', () => {
    it('acts with her token, from her address', async () => {
      mockPrisma.googleMailConnection.findUnique.mockResolvedValueOnce(connection);
      expect(await service.authorizedClient('user-1')).toEqual({ client: google, googleEmail: 'valerie@gmail.com' });
      expect(google.setCredentials).toHaveBeenCalledWith({ refresh_token: 'refresh-1' });
    });

    it('is null when not connected or off, revoked when withdrawn', async () => {
      expect(await service.authorizedClient('user-1')).toBeNull();
      mockPrisma.googleMailConnection.findUnique.mockResolvedValueOnce({ ...connection, revokedAt: new Date() });
      expect(await service.authorizedClient('user-1')).toBe('revoked');
      service = new MailConnectionService(mockPrisma as any, configWith({ enabled: false }) as any);
      expect(await service.authorizedClient('user-1')).toBeNull();
    });
  });
});
