import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CalendarSyncStatus } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';

import { PrismaService } from '../../prisma/prisma.service';

import { googleCalendarConfig, type GoogleCalendarConfig } from './google-calendar-config';
import { decryptToken, encryptToken } from './token-crypto';

/** Create, change and delete events: no access to the rest of her Google account. */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
/** The names of her calendars, to pick the one her appointments go to (optional). */
export const CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';

const CALENDAR_LIST = 'https://www.googleapis.com/calendar/v3/users/me/calendarList';

/** One of her calendars where events can be written. Her main one has the id `primary`. */
export interface GoogleCalendarOption {
  id: string;
  name: string;
  primary: boolean;
  color: string | null;
}

export interface CalendarConnectionStatus {
  /** The sync is on for this deployment: otherwise the settings hide the section */
  enabled: boolean;
  connected: boolean;
  googleEmail: string | null;
  inviteByDefault: boolean;
  /** She withdrew the access from her Google account: she has to connect again */
  revoked: boolean;
  /** The calendar her appointments go to (`primary`: her main one) */
  calendarId: string | null;
  /** She gave access to the list of her calendars: she can pick one (else connect again) */
  canChooseCalendar: boolean;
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
      calendarId: connection?.calendarId ?? null,
      canChooseCalendar: !!connection?.scopes.includes(CALENDAR_LIST_SCOPE),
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

  async updateSettings(
    userId: string,
    { inviteByDefault, calendarId }: { inviteByDefault?: boolean; calendarId?: string },
  ): Promise<CalendarConnectionStatus> {
    this.assertEnabled();
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId } });
    if (!connection) throw new NotFoundException("Votre Google Agenda n'est pas connecté");

    const changesCalendar = calendarId !== undefined && calendarId !== connection.calendarId;
    if (changesCalendar && !(await this.listCalendars(userId)).some((c) => c.id === calendarId)) {
      throw new BadRequestException("Cet agenda n'existe pas ou vous ne pouvez pas y ajouter d'événements.");
    }
    await this.prisma.googleCalendarConnection.update({
      where: { userId },
      data: { ...(inviteByDefault !== undefined && { inviteByDefault }), ...(changesCalendar && { calendarId }) },
    });
    if (changesCalendar) {
      // Her upcoming events move to the new calendar: the settings send them right after
      await this.prisma.appointment.updateMany({
        where: { practitionerId: userId, googleEventId: { not: null }, startAt: { gte: new Date() } },
        data: { calendarSyncStatus: CalendarSyncStatus.PENDING, calendarSyncAttempts: 0, calendarSyncError: null },
      });
    }
    return this.status(userId);
  }

  /**
   * Her calendars where events can be written (owner or editor), her main one first. Needs the
   * list access, given when she connected (else she connects again).
   */
  async listCalendars(userId: string): Promise<GoogleCalendarOption[]> {
    const calendar = await this.authorizedClient(userId);
    if (calendar === null) throw new NotFoundException("Votre Google Agenda n'est pas connecté");
    if (calendar === 'revoked') throw new BadRequestException("L'accès à votre Google Agenda a été retiré : reconnectez-le.");
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId }, select: { scopes: true } });
    if (!connection?.scopes.includes(CALENDAR_LIST_SCOPE)) {
      throw new BadRequestException("Reconnectez Google Agenda pour choisir l'agenda de vos rendez-vous.");
    }

    type Entry = { id: string; summary?: string; summaryOverride?: string; primary?: boolean; backgroundColor?: string };
    const items: Entry[] = [];
    let pageToken: string | undefined;
    try {
      do {
        const { data } = await calendar.client.request<{ items?: Entry[]; nextPageToken?: string }>({
          url: CALENDAR_LIST,
          params: { minAccessRole: 'writer', ...(pageToken && { pageToken }) },
        });
        items.push(...(data.items ?? []));
        pageToken = data.nextPageToken;
      } while (pageToken);
    } catch (error) {
      if ((error as { response?: { data?: { error?: string } } })?.response?.data?.error === 'invalid_grant') {
        await this.markRevoked(userId);
        throw new BadRequestException("L'accès à votre Google Agenda a été retiré : reconnectez-le.");
      }
      throw new BadRequestException("La liste de vos agendas ne s'est pas chargée. Réessayez.");
    }

    return items
      .map((c) => ({
        // Her main calendar is stored as "primary", like before she picked one
        id: c.primary ? 'primary' : c.id,
        name: c.summaryOverride ?? c.summary ?? c.id,
        primary: !!c.primary,
        color: c.backgroundColor ?? null,
      }))
      .sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name, 'fr'));
  }

  /**
   * Withdraws the access at Google, then forgets the token. Events already in her calendar stay
   * there; Google refusing the revocation (already withdrawn) does not stop the disconnection.
   */
  async disconnect(userId: string): Promise<CalendarConnectionStatus & { id: string | null }> {
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId } });
    if (!connection) return { id: null, ...(await this.status(userId)) };

    const tokenKey = this.settings.tokenKey;
    if (tokenKey && !connection.revokedAt) {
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
  async authorizedClient(userId: string): Promise<{ client: OAuth2Client; calendarId: string } | 'revoked' | null> {
    const tokenKey = this.settings.tokenKey;
    if (!this.settings.enabled || !tokenKey) return null;
    const connection = await this.prisma.googleCalendarConnection.findUnique({ where: { userId } });
    if (!connection) return null;
    if (connection.revokedAt) return 'revoked';
    const client = this.createClient();
    client.setCredentials({ refresh_token: decryptToken(connection.refreshTokenEncrypted, tokenKey) });
    return { client, calendarId: connection.calendarId };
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
