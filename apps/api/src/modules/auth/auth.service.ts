import { createHash, randomBytes, randomUUID } from 'crypto';

import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuditAction, Prisma, User } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';

import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { decryptToken, encryptToken } from '../google-calendar/token-crypto';
import { UsersService } from '../users/users.service';

import {
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  otpauthUrl,
  verifyCode,
} from './two-factor/totp';

/** Shown on the sign-in page: the Google account is fine, but nobody registered its address. */
export const NOT_REGISTERED =
  'Cette adresse Google n’est pas enregistrée dans l’application. Demandez à l’administratrice de créer votre compte avec cette adresse.';
export const ACCOUNT_DISABLED =
  'Ce compte est désactivé. Demandez à l’administratrice de le réactiver.';
export const WRONG_CODE =
  'Ce code n’est pas bon. Tapez le code à 6 chiffres affiché en ce moment par votre application, ou un code de secours.';
export const CHALLENGE_EXPIRED = 'La vérification a pris trop de temps. Reconnectez-vous avec Google.';

/** Time to type the code after Google, with the signed challenge kept by the sign-in page. */
const CHALLENGE_EXPIRES_IN = '5m';

/**
 * Google said who she is; the second step (a code from her authenticator app) is still to do.
 * `setup` is there until she has confirmed her app once: the secret to add to it.
 */
export interface TwoFactorChallenge {
  twoFactor: 'setup' | 'verify';
  challengeToken: string;
  setup?: { secret: string; otpauthUrl: string };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly googleClient: OAuth2Client;
  /** Encrypts the secrets of the authenticator apps stored in the database */
  private readonly secretKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.googleClient = new OAuth2Client(this.config.get<string>('google.clientId'));
    this.secretKey = this.config.getOrThrow<Buffer>('twoFactor.key');
  }

  /**
   * Issues an access token and a new refresh token. `sessionExpiresAt` keeps the expiry of the
   * session being refreshed, so a session ends `jwt.refreshExpiresIn` after sign-in at the latest.
   * `deviceId` identifies the browser across sessions (kept in its cookie); a new one if absent.
   */
  async login(user: User, ipAddress?: string, userAgent?: string, sessionExpiresAt?: Date, deviceId: string = randomUUID()) {
    const payload = { sub: user.id, email: user.email, role: user.role, did: deviceId };

    const accessToken = this.jwtService.sign(payload);

    // Generate refresh token
    const rawToken = randomBytes(64).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt =
      sessionExpiresAt ??
      new Date(Date.now() + this.parseExpiry(this.config.get('jwt.refreshExpiresIn', '10h')));

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent ?? null,
        deviceId,
      },
    });

    return {
      accessToken,
      refreshToken: rawToken,
      refreshExpiresAt: expiresAt,
      deviceId,
      expiresIn: this.parseExpiry(this.config.get('jwt.expiresIn', '15m')) / 1000,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    };
  }

  async refreshTokens(rawToken: string | undefined, ipAddress?: string, userAgent?: string) {
    if (!rawToken) throw new UnauthorizedException('Session expirée');

    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });

    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token invalide ou expiré');
    }

    // Rotate: revoke old, issue new
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: stored.userId } });
    if (!user.isActive) throw new UnauthorizedException('Compte désactivé');
    // Issued before her sessions were cut (e.g. a refresh racing the cut-off): refused too
    if (user.sessionsRevokedAt && stored.createdAt <= user.sessionsRevokedAt) {
      throw new UnauthorizedException('Refresh token invalide ou expiré');
    }

    return this.login(user, ipAddress, userAgent, stored.expiresAt, stored.deviceId ?? undefined);
  }

  async logout(rawToken: string) {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawToken) },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * The only way to sign in: a Google ID token, verified with Google, whose verified e-mail
   * belongs to a registered, active user, then a code from her authenticator app
   * (`completeTwoFactor`). Never creates an account, never opens a session by itself.
   */
  async validateGoogleToken(idToken: string): Promise<TwoFactorChallenge> {
    // A malformed, expired, forged or foreign token is a refused sign-in, not a server error
    const ticket = await this.googleClient
      .verifyIdToken({ idToken, audience: this.config.get<string>('google.clientId') })
      .catch(() => {
        throw new UnauthorizedException('La connexion avec Google a échoué. Réessayez.');
      });

    const payload = ticket.getPayload();
    if (!payload?.email || !payload.email_verified) {
      throw new UnauthorizedException(
        'L’adresse de ce compte Google n’est pas vérifiée par Google. Vérifiez-la, puis réessayez.',
      );
    }

    const user = await this.findRegisteredUser(payload.email);

    // Bound at her first Google sign-in: another Google account with this address is refused
    if (user.googleId && user.googleId !== payload.sub) throw new UnauthorizedException(NOT_REGISTERED);
    if (!user.googleId) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { googleId: payload.sub, avatarUrl: payload.picture ?? null },
      });
    }

    return this.twoFactorChallenge(user);
  }

  /**
   * The second step: a code of her app (or, once enrolled, one of her recovery codes) for the
   * challenge given after Google. The first code confirms the enrolment and returns her
   * recovery codes, shown once.
   */
  async completeTwoFactor(
    challengeToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string,
    deviceId?: string,
  ) {
    const userId = await this.readChallenge(challengeToken);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.isActive) throw new UnauthorizedException(ACCOUNT_DISABLED);
    if (!user.twoFactorSecret) throw new UnauthorizedException(CHALLENGE_EXPIRED);

    const enrolling = !user.twoFactorEnabledAt;
    const recoveryCodes = enrolling ? await this.confirmEnrolment(user, code) : undefined;
    const passed = enrolling ? recoveryCodes !== undefined : await this.secondFactorPasses(user, code);
    if (!passed) {
      // Never turns a refused code into a server error: a failed write is only logged
      await this.audit
        .log({
          userId: user.id,
          action: AuditAction.LOGIN_FAILED,
          entity: 'session',
          ipAddress,
          userAgent,
          deviceId,
          // Kept in the trail, but the failed_2fa signal skips it
          ...(enrolling && { metadata: { enrolling: true } }),
        })
        .catch(() => this.logger.error('Audit entry not written'));
      throw new UnauthorizedException(WRONG_CODE);
    }

    const session = await this.startSession(user, ipAddress, userAgent, deviceId);
    return { ...session, recoveryCodes };
  }

  /**
   * A code of her app, or one of her recovery codes, for a signed-in user who confirmed her app.
   * Records nothing: the caller does, with what was being confirmed.
   */
  async checkSecondFactor(userId: string, code: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.twoFactorEnabledAt || !user.twoFactorSecret || !(await this.secondFactorPasses(user, code))) {
      throw new UnauthorizedException(WRONG_CODE);
    }
  }

  /** The first code of her app confirms it: her recovery codes, shown once; undefined if wrong. */
  private async confirmEnrolment(user: User, code: string): Promise<string[] | undefined> {
    const step = this.appCodeStep(user, code);
    if (step === null) return undefined;
    const recoveryCodes = generateRecoveryCodes();
    const confirmed = await this.useAppCode(user, step, {
      twoFactorEnabledAt: new Date(),
      twoFactorRecoveryCodes: recoveryCodes.map(hashRecoveryCode),
    });
    return confirmed ? recoveryCodes : undefined;
  }

  /** Once enrolled: the current code of her app, else one of her recovery codes, each once. */
  private async secondFactorPasses(user: User, code: string): Promise<boolean> {
    const step = this.appCodeStep(user, code);
    if (step !== null) return this.useAppCode(user, step);

    const hash = hashRecoveryCode(code);
    if (!user.twoFactorRecoveryCodes.includes(hash)) return false;
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, twoFactorRecoveryCodes: { has: hash } },
      data: { twoFactorRecoveryCodes: user.twoFactorRecoveryCodes.filter((h) => h !== hash) },
    });
    return count > 0;
  }

  /** The step of a valid code of her app; an unreadable secret matches none. */
  private appCodeStep(user: User, code: string): number | null {
    const secret = user.twoFactorSecret ? this.readSecret(user.twoFactorSecret) : null;
    return secret === null ? null : verifyCode(secret, code, user.twoFactorLastStep);
  }

  /** Conditional update: two requests with the same code cannot both pass. */
  private async useAppCode(user: User, step: number, data: Prisma.UserUpdateManyMutationInput = {}): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, OR: [{ twoFactorLastStep: null }, { twoFactorLastStep: { lt: step } }] },
      data: { twoFactorLastStep: step, ...data },
    });
    return count > 0;
  }

  /**
   * Local development and end-to-end tests only (see DevLoginModule, which exists only there):
   * signs in a registered, active user by e-mail, with the same checks as Google.
   */
  async devLogin(email: string, ipAddress?: string, userAgent?: string, deviceId?: string) {
    const user = await this.findRegisteredUser(email);
    return this.startSession(user, ipAddress, userAgent, deviceId);
  }

  private async findRegisteredUser(email: string): Promise<User> {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());
    if (!user) throw new UnauthorizedException(NOT_REGISTERED);
    if (!user.isActive) throw new UnauthorizedException(ACCOUNT_DISABLED);
    return user;
  }

  /** After Google: a short-lived challenge, and the secret to add to her app if not done yet. */
  private async twoFactorChallenge(user: User): Promise<TwoFactorChallenge> {
    const challengeToken = this.jwtService.sign(
      { sub: user.id, typ: 'two-factor' },
      { secret: this.challengeSecret(), expiresIn: CHALLENGE_EXPIRES_IN },
    );
    if (user.twoFactorEnabledAt && user.twoFactorSecret) return { twoFactor: 'verify', challengeToken };

    // The same secret until she confirms it, so a second try works with what she already scanned.
    // Unreadable (written by an older version, another key): never confirmed, so a new one is safe.
    let secret = user.twoFactorSecret ? this.readSecret(user.twoFactorSecret) : null;
    if (!secret) {
      secret = generateSecret();
      await this.prisma.user.update({
        where: { id: user.id },
        data: { twoFactorSecret: encryptToken(secret, this.secretKey) },
      });
    }
    return { twoFactor: 'setup', challengeToken, setup: { secret, otpauthUrl: otpauthUrl(secret, user.email) } };
  }

  private async readChallenge(challengeToken: string): Promise<string> {
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string; typ?: string }>(challengeToken, {
        secret: this.challengeSecret(),
      });
      if (payload.typ !== 'two-factor' || !payload.sub) throw new Error('Not a challenge');
      return payload.sub;
    } catch {
      throw new UnauthorizedException(CHALLENGE_EXPIRED);
    }
  }

  /** The stored secret of her app, decrypted; null when unreadable (other key, altered, in clear). */
  private readSecret(stored: string): string | null {
    try {
      return decryptToken(stored, this.secretKey);
    } catch {
      return null;
    }
  }

  /** Its own key: a challenge can never be used as an access token, nor the other way round. */
  private challengeSecret(): string {
    return `${this.config.getOrThrow<string>('jwt.secret')}:two-factor`;
  }

  private async startSession(user: User, ipAddress?: string, userAgent?: string, deviceId?: string) {
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.login(user, ipAddress, userAgent, undefined, deviceId);
  }

  private parseExpiry(expiry: string): number {
    const units: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 3600 * 1000,
      d: 86400 * 1000,
    };
    const match = expiry.match(/^(\d+)([smhd])$/);
    if (!match) return 15 * 60 * 1000; // default 15min
    return parseInt(match[1]) * (units[match[2]] ?? 1000);
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
