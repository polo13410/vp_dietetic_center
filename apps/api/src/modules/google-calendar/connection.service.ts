import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CalendarSyncStatus } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';

import { PrismaService } from '../../prisma/prisma.service';

import { EVENT_COLOR_IDS } from './event-mapper';
import { googleCalendarConfig, type GoogleCalendarConfig } from './google-calendar-config';
import { decryptToken, encryptToken } from './token-crypto';

/** Events of the calendars she owns, her main one included: not the calendars shared with her, nor the rest of her Google account. A connection made before with the wider `calendar.events` keeps working. */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';

/**
 * Her appointments always go to her main calendar. In another one (xxx@group.calendar.google.com)
 * Google makes that calendar the organizer: the patient's invitation would come from an address
 * she does not know.
 */
export const PRIMARY_CALENDAR = 'primary';

export interface CalendarConnectionStatus {
  /** The sync is on for this deployment: otherwise the settings hide the section */
  enabled: boolean;
  connected: boolean;
  googleEmail: string | null;
  inviteByDefault: boolean;
  /** She withdrew the access from her Google account: she has to connect again */
  revoked: boolean;
  /** Colour of her appointments in Google Calendar ("1".."11"), null: her calendar's colour */
  colorId: string | null;
  /** Her appointments not in her calendar yet (Google did not answer): she sends them again */
  pendingCount: number;
}

/**
 * A practitioner's link to her Google Calendar (lot 17). She gives access from the settings
 * (Google's consent popup, then a one-time code sent here); the refresh token is kept encrypted
 * and only for the Google account she signs in with.
 */
@Injectable()
export class CalendarConnectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private get settings(): GoogleCalendarConfig {
    return this.config.get<GoogleCalendarConfig>('googleCalendar') ?? googleCalendarConfig({});
  }

  /** An OAuth client for the popup flow (`postmessage`: no redirect URI). Replaced in the tests. */
  createClient(): OAuth2Client {
    return new OAuth2Client({
      clientId: this.config.get<string>('google.clientId'),
      clientSecret: this.settings.clientSecret,
      redirectUri: 'postmessage',
    });
  }

  async status(userId: string): Promise<CalendarConnectionStatus> {
    const enabled = this.settings.enabled;
    const connection = enabled
      ? await this.prisma.googleCalendarConnection.findUnique({ where: { userId } })
      : null;
    const pendingCount = connection
      ? await this.prisma.appointment.count({
          where: { practitionerId: userId, calendarSyncStatus: CalendarSyncStatus.PENDING },
        })
      : 0;
    return {
      enabled,
      connected: !!connection,
      googleEmail: connection?.googleEmail ?? null,
      inviteByDefault: connection?.inviteByDefault ?? true,
      revoked: !!connection?.revokedAt,
      colorId: connection?.colorId ?? null,
      pendingCount,
    };
  }

  /** Exchanges the consent code for her refresh token and keeps it. */
  async connect(userId: string, code: string): Promise<CalendarConnectionStatus & { id: string }> {
    const tokenKey = this.assertEnabled();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    const client = this.createClient();

    const { tokens } = await client.getToken(code).catch(() => {
      throw new BadRequestException("L'autorisation Google a échoué. Réessayez.");
    });

    // The calendar of the account she signs in with, not of another of her Google accounts
    const ticket = tokens.id_token
      ? await client
          .verifyIdToken({ idToken: tokens.id_token, audience: this.config.get<string>('google.clientId') })
          .catch(() => null)
      : null;
    const email = ticket?.getPayload()?.email?.toLowerCase();
    if (!email) throw new BadRequestException("L'autorisation Google a échoué. Réessayez.");
    if (email !== user.email.toLowerCase()) {
      throw new BadRequestException(
        `Choisissez le compte Google avec lequel vous vous connectez (${user.email}), pas ${email}.`,
      );
    }

    const scopes = tokens.scope?.split(' ').filter(Boolean) ?? [];
    if (!scopes.includes(CALENDAR_SCOPE)) {
      throw new BadRequestException("Cochez l'accès à Google Agenda dans la fenêtre de Google, puis réessayez.");
    }
    if (!tokens.refresh_token) {
      // Google gives it on the first consent only: an access granted before must be withdrawn
      throw new BadRequestException(
        "Google n'a pas donné d'accès durable à l'agenda. Retirez l'accès de l'application sur " +
          'https://myaccount.google.com/permissions, puis réessayez.',
      );
    }

    const data = {
      googleEmail: email,
      calendarId: PRIMARY_CALENDAR,
      refreshTokenEncrypted: encryptToken(tokens.refresh_token, tokenKey),
      scopes,
      connectedAt: new Date(),
      revokedAt: null,
    };
    const connection = await this.prisma.googleCalendarConnection.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    // Connecting again: her upcoming appointments that failed (access withdrawn) are pending
    // again, for her to send from the settings, so her calendar catches up
    await this.prisma.appointment.updateMany({
      where: { practitionerId: userId, calendarSyncStatus: CalendarSyncStatus.FAILED, startAt: { gte: new Date() } },
      data: { calendarSyncStatus: CalendarSyncStatus.PENDING, calendarSyncAttempts: 0, calendarSyncError: null },
    });
    return { id: connection.id, ...(await this.status(userId)) };
  }

  /**
   * Whether the patient is invited by default, and the colour of her appointments (null: her
   * calendar's). The colour goes with each appointment sent from now on: her events already in
   * Google are not sent again for it, which could e-mail the patients.
   */
  async updateSettings(
    userId: string,
    { inviteByDefault, colorId }: { inviteByDefault?: boolean; colorId?: string | null },
  ): Promise<CalendarConnectionStatus> {
    this.assertEnabled();
    if (colorId != null && !(EVENT_COLOR_IDS as readonly string[]).includes(colorId)) {
      throw new BadRequestException("Cette couleur n'existe pas dans Google Agenda.");
    }
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId } });
    if (!connection) throw new NotFoundException("Votre Google Agenda n'est pas connecté");

    await this.prisma.googleCalendarConnection.update({
      where: { userId },
      data: { ...(inviteByDefault !== undefined && { inviteByDefault }), ...(colorId !== undefined && { colorId }) },
    });
    return this.status(userId);
  }

  /**
   * Withdraws the access at Google (unless her Gmail still uses it), then forgets the token. Events already in her calendar stay
   * there; Google refusing the revocation (already withdrawn) does not stop the disconnection.
   */
  async disconnect(userId: string): Promise<CalendarConnectionStatus & { id: string | null }> {
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId } });
    if (!connection) return { id: null, ...(await this.status(userId)) };

    const tokenKey = this.settings.tokenKey;
    // Withdrawing it at Google withdraws the whole access of the app: not while her Gmail uses it
    const mail = await this.prisma.googleMailConnection.findUnique({ where: { userId }, select: { id: true } });
    if (tokenKey && !connection.revokedAt && !mail) {
      try {
        await this.createClient().revokeToken(decryptToken(connection.refreshTokenEncrypted, tokenKey));
      } catch {
        // Already withdrawn, or Google unreachable: the token is forgotten anyway
      }
    }
    await this.prisma.googleCalendarConnection.delete({ where: { userId } });
    return { id: connection.id, ...(await this.status(userId)) };
  }

  /**
   * A client acting on her calendar (it refreshes its access token by itself), `revoked` when she
   * withdrew the access, null when she never connected it or the sync is off.
   */
  async authorizedClient(
    userId: string,
  ): Promise<{ client: OAuth2Client; calendarId: string; colorId: string | null } | 'revoked' | null> {
    const tokenKey = this.settings.tokenKey;
    if (!this.settings.enabled || !tokenKey) return null;
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId } });
    if (!connection) return null;
    if (connection.revokedAt) return 'revoked';
    const client = this.createClient();
    client.setCredentials({ refresh_token: decryptToken(connection.refreshTokenEncrypted, tokenKey) });
    return { client, calendarId: PRIMARY_CALENDAR, colorId: connection.colorId };
  }

  /** Google refused her token: the settings and the agenda ask her to connect again. */
  async markRevoked(userId: string): Promise<void> {
    await this.prisma.googleCalendarConnection.update({ where: { userId }, data: { revokedAt: new Date() } });
  }

  /**
   * For the booking form: whether her appointments go to her calendar (connected, access not
   * withdrawn) and whether « Inviter le patient » starts ticked. Null when they do not.
   */
  async bookingSettings(userId: string): Promise<{ inviteByDefault: boolean } | null> {
    if (!this.settings.enabled) return null;
    const connection = await this.prisma.googleCalendarConnection.findUnique({
      where: { userId },
      select: { inviteByDefault: true, revokedAt: true },
    });
    return connection && !connection.revokedAt ? { inviteByDefault: connection.inviteByDefault } : null;
  }

  /** Whether her appointments go to Google: on, and a calendar connected (even withdrawn). */
  async isConnected(userId: string): Promise<boolean> {
    if (!this.settings.enabled) return false;
    return !!(await this.prisma.googleCalendarConnection.findUnique({ where: { userId }, select: { id: true } }));
  }

  private assertEnabled(): Buffer {
    const { enabled, tokenKey } = this.settings;
    if (!enabled || !tokenKey) {
      throw new BadRequestException("La synchronisation avec Google Agenda n'est pas activée.");
    }
    return tokenKey;
  }
}
