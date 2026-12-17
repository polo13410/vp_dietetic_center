import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

import { PrismaService } from '../../prisma/prisma.service';

import { googleCalendarConfig, type GoogleCalendarConfig } from './google-calendar-config';
import { decryptToken, encryptToken } from './token-crypto';

/** Sending mail as her, nothing else: not reading her mailbox nor her drafts. */
export const MAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export interface MailConnectionStatus {
  /** On with the calendar sync of this deployment: otherwise the settings hide the section */
  enabled: boolean;
  connected: boolean;
  googleEmail: string | null;
  /** She withdrew the access from her Google account: she has to connect again */
  revoked: boolean;
}

/**
 * A practitioner's Gmail, to send her invoices from her own address. Same OAuth client, key and
 * consent popup as her calendar (on when the calendar sync is configured), but its own token:
 * she connects and disconnects it on its own.
 */
@Injectable()
export class MailConnectionService {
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

  async status(userId: string): Promise<MailConnectionStatus> {
    const enabled = this.settings.enabled;
    const connection = enabled ? await this.prisma.googleMailConnection.findUnique({ where: { userId } }) : null;
    return {
      enabled,
      connected: !!connection,
      googleEmail: connection?.googleEmail ?? null,
      revoked: !!connection?.revokedAt,
    };
  }

  /** Exchanges the consent code for her refresh token and keeps it, encrypted. */
  async connect(userId: string, code: string): Promise<MailConnectionStatus & { id: string }> {
    const tokenKey = this.assertEnabled();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    const client = this.createClient();

    const { tokens } = await client.getToken(code).catch(() => {
      throw new BadRequestException("L'autorisation Google a échoué. Réessayez.");
    });

    // Her invoices leave from the account she signs in with, not from another of her accounts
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
    if (!scopes.includes(MAIL_SCOPE)) {
      throw new BadRequestException("Cochez l'envoi d'e-mails avec Gmail dans la fenêtre de Google, puis réessayez.");
    }
    if (!tokens.refresh_token) {
      // Google gives it on the first consent only: an access granted before must be withdrawn
      throw new BadRequestException(
        "Google n'a pas donné d'accès durable à Gmail. Retirez l'accès de l'application sur " +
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
    const connection = await this.prisma.googleMailConnection.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return { id: connection.id, ...(await this.status(userId)) };
  }

  /**
   * Forgets the token. Withdrawing it at Google would withdraw the whole access of the app, her
   * calendar's too: only done when her calendar is not connected.
   */
  async disconnect(userId: string): Promise<MailConnectionStatus & { id: string | null }> {
    const connection = await this.prisma.googleMailConnection.findUnique({ where: { userId } });
    if (!connection) return { id: null, ...(await this.status(userId)) };

    const tokenKey = this.settings.tokenKey;
    const calendar = await this.prisma.googleCalendarConnection.findUnique({ where: { userId }, select: { id: true } });
    if (tokenKey && !connection.revokedAt && !calendar) {
      try {
        await this.createClient().revokeToken(decryptToken(connection.refreshTokenEncrypted, tokenKey));
      } catch {
        // Already withdrawn, or Google unreachable: the token is forgotten anyway
      }
    }
    await this.prisma.googleMailConnection.delete({ where: { userId } });
    return { id: connection.id, ...(await this.status(userId)) };
  }

  /** A client sending as her, `revoked` when she withdrew the access, null when not connected or off. */
  async authorizedClient(userId: string): Promise<{ client: OAuth2Client; googleEmail: string } | 'revoked' | null> {
    const tokenKey = this.settings.tokenKey;
    if (!this.settings.enabled || !tokenKey) return null;
    const connection = await this.prisma.googleMailConnection.findUnique({ where: { userId } });
    if (!connection) return null;
    if (connection.revokedAt) return 'revoked';
    const client = this.createClient();
    client.setCredentials({ refresh_token: decryptToken(connection.refreshTokenEncrypted, tokenKey) });
    return { client, googleEmail: connection.googleEmail };
  }

  /** Google refused her token: the settings and the send dialog ask her to connect again. */
  async markRevoked(userId: string): Promise<void> {
    await this.prisma.googleMailConnection.update({ where: { userId }, data: { revokedAt: new Date() } });
  }

  private assertEnabled(): Buffer {
    const { enabled, tokenKey } = this.settings;
    if (!enabled || !tokenKey) throw new BadRequestException("L'envoi par Gmail n'est pas activé.");
    return tokenKey;
  }
}
