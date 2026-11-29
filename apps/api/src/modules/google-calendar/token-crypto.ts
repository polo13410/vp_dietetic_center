import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * Encryption of the Google refresh tokens kept in the database (lot 17): AES-256-GCM with a key
 * from Secret Manager, so a database dump alone never gives access to a practitioner's calendar.
 *
 * Stored form: `v1.<iv>.<tag>.<ciphertext>`, each part in base64url. The version lets the key or
 * the algorithm change later without guessing how an old value was written.
 */

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

/** The 32-byte key from its base64 form (`openssl rand -base64 32`). */
export function parseTokenKey(base64: string): Buffer {
  const key = Buffer.from(base64.trim(), 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must be ${KEY_BYTES} bytes in base64 (openssl rand -base64 32)`);
  }
  return key;
}

export function encryptToken(plain: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, ...[iv, tag, ciphertext].map((part) => part.toString('base64url'))].join('.');
}

/** Throws if the value was altered or encrypted with another key. */
export function decryptToken(stored: string, key: Buffer): string {
  const [version, iv, tag, ciphertext, ...extra] = stored.split('.');
  if (version !== VERSION || !iv || !tag || ciphertext === undefined || extra.length) {
    throw new Error('Unknown encrypted token format');
  }
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}
