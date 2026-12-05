import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * Field encryption of the clinical texts (notes, medical file, GP reports…): AES-256-GCM with a
 * data key (DEK) kept in the database wrapped by Cloud KMS, so a database dump or a backup alone
 * never shows a note in clear.
 *
 * Stored form: `enc1.<dekId>.<iv>.<tag>.<ciphertext>` (base64url parts). The data key's id lets a
 * new key encrypt new values while older ones stay readable. The column (`Model.field`) is
 * authenticated data: a value copied into another column does not decrypt.
 * shortcut: the row id is not authenticated, so a value copied to another row of the same column
 * still decrypts; add it when someone with write access to the database is in the threat model.
 */

export const ENCRYPTED_PREFIX = 'enc1.';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
export const DEK_BYTES = 32;

export interface DataKey {
  id: string;
  key: Buffer;
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}

export function encryptField(plain: string, dek: DataKey, column: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, dek.key, iv);
  cipher.setAAD(Buffer.from(column));
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url'));
  return `${ENCRYPTED_PREFIX}${dek.id}.${parts.join('.')}`;
}

/** The id of the data key that encrypted the value. */
export function dataKeyIdOf(stored: string): string {
  return stored.slice(ENCRYPTED_PREFIX.length).split('.')[0];
}

/** Throws if the value was altered, moved to another column or encrypted with another key. */
export function decryptField(stored: string, key: Buffer, column: string): string {
  const [dekId, iv, tag, ciphertext, ...extra] = stored.slice(ENCRYPTED_PREFIX.length).split('.');
  if (!isEncrypted(stored) || !dekId || !iv || !tag || ciphertext === undefined || extra.length) {
    throw new Error('Unknown encrypted field format');
  }
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(column));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}
