import { devLoginEnabled } from '../modules/auth/dev-login/dev-login-enabled';
import { googleCalendarConfig } from '../modules/google-calendar/google-calendar-config';
import { parseTokenKey } from '../modules/google-calendar/token-crypto';

/**
 * The JWT signing secret. A known default is only acceptable in development: in production a
 * missing or short secret would let anyone forge sessions, so the API refuses to start.
 */
function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) {
    throw new Error('JWT_SECRET must be set (at least 32 characters) in production');
  }
  return secret ?? 'dev-secret-change-in-prod';
}

/**
 * The key encrypting the secrets of the authenticator apps (and Google’s refresh tokens) in the
 * database, so a dump alone never gives anyone’s second step. Required in production; a fixed
 * key elsewhere, so development and tests need nothing.
 */
function twoFactorKey(): Buffer {
  const key = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (key) return parseTokenKey(key);
  if (process.env.NODE_ENV === 'production') {
    throw new Error('TOKEN_ENCRYPTION_KEY must be set in production (openssl rand -base64 32)');
  }
  return Buffer.alloc(32, 'dev-two-factor-key');
}

export const configuration = () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),

  database: {
    url: process.env.DATABASE_URL,
  },

  jwt: {
    secret: jwtSecret(),
    expiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
    // Length of a session (a working day). Counted from sign-in: refreshing does not extend it.
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '10h',
  },

  twoFactor: {
    key: twoFactorKey(),
  },

  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
  },

  // Appointments pushed to the practitioners' Google Calendar (lot 17). Off by default; once on,
  // a missing client secret or encryption key throws here: the API refuses to start.
  googleCalendar: googleCalendarConfig(),

  // Sign-in without Google (local development and tests). Asked for on staging or prod, it
  // throws here: the API refuses to start.
  devLogin: devLoginEnabled(),

  // Documents bucket; empty in development (files then go to a local folder)
  gcs: {
    bucketName: process.env.GCS_BUCKET_NAME ?? '',
  },

  throttle: {
    ttl: parseInt(process.env.THROTTLE_TTL ?? '60000', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT ?? '300', 10),
  },
});
