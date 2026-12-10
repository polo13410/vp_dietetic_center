import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuditAction } from '@prisma/client';
import type { CookieOptions, Request, Response } from 'express';

import { Public } from '../../common/decorators/public.decorator';
import { Audited, type AuditedOptions } from '../audit/audited.decorator';
import { SESSION_COOKIE, parseSessionCookie, sessionCookieValue } from '../audit/device';

import { AuthService } from './auth.service';
import { GoogleLoginDto } from './dto/google-login.dto';
import { TwoFactorDto } from './dto/two-factor.dto';

/** Sign-in endpoints: few attempts per IP. */
export const SIGN_IN_LIMIT = { default: { limit: 10, ttl: 60_000 } };

/** A sign-in is logged as LOGIN for the user it signed in. */
export const SIGN_IN_AUDIT: AuditedOptions = {
  action: AuditAction.LOGIN,
  entity: 'session',
  entityId: 'result:user.id',
  userId: 'result:user.id',
};

// Sent only to /api/v1/auth/* (refresh and logout), never readable by scripts
const REFRESH_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api/v1/auth',
};

// The device id outlives sessions (Chrome's maximum); the refresh token still expires server-side
const SESSION_COOKIE_MAX_AGE = 400 * 24 * 3600 * 1000;

/** `<deviceId>.<refresh token>`, or `<deviceId>.` once signed out. */
function setSessionCookie(res: Response, deviceId: string, refreshToken?: string) {
  res.cookie(SESSION_COOKIE, sessionCookieValue(deviceId, refreshToken), {
    ...REFRESH_COOKIE_OPTIONS,
    maxAge: SESSION_COOKIE_MAX_AGE,
  });
}

/** The device id kept by this browser, if any. */
export function cookieDeviceId(req: Request): string | undefined {
  return parseSessionCookie(req.cookies[SESSION_COOKIE]).deviceId;
}

type Session = Awaited<ReturnType<AuthService['login']>>;

/** Sets the session cookie, gives the device to the audit trail, and returns the rest to the app. */
export function sendSession(res: Response, session: Session) {
  setSessionCookie(res, session.deviceId, session.refreshToken);
  res.locals.deviceId = session.deviceId;
  return { accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user };
}

@ApiTags('auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /** First step: Google. Opens no session, only the challenge for the code of her app. */
  @Public()
  @Post('google')
  @Throttle(SIGN_IN_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Connexion avec Google, première étape (le seul moyen de se connecter)' })
  googleLogin(@Body() dto: GoogleLoginDto) {
    return this.authService.validateGoogleToken(dto.idToken);
  }

  /** Second step: the code of her authenticator app (or a recovery code) opens the session. */
  @Public()
  @Post('two-factor')
  @Audited(SIGN_IN_AUDIT)
  @Throttle(SIGN_IN_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Connexion, deuxième étape : code de l’application d’authentification' })
  async twoFactor(@Body() dto: TwoFactorDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { recoveryCodes, ...session } = await this.authService.completeTwoFactor(
      dto.challengeToken,
      dto.code,
      req.ip,
      req.headers['user-agent'],
      cookieDeviceId(req),
    );
    return { ...sendSession(res, session), recoveryCodes };
  }

  // Public: the refresh token (an opaque value from the cookie) is checked by the service
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Rafraichir le token d'acces" })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const session = await this.authService.refreshTokens(
      parseSessionCookie(req.cookies[SESSION_COOKIE]).refreshToken,
      req.ip,
      req.headers['user-agent'],
    );
    const { accessToken, expiresIn } = sendSession(res, session);
    return { accessToken, expiresIn };
  }

  @Post('logout')
  @Audited({ action: AuditAction.LOGOUT, entity: 'session' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Déconnexion' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { deviceId, refreshToken } = parseSessionCookie(req.cookies[SESSION_COOKIE]);
    if (refreshToken) {
      await this.authService.logout(refreshToken);
    }
    if (deviceId) setSessionCookie(res, deviceId);
    else res.clearCookie(SESSION_COOKIE, REFRESH_COOKIE_OPTIONS);
  }
}
