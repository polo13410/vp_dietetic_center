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

/**
 * Files (the patients' documents): `enc1` | id length (1 byte) | data key id | iv | tag |
 * ciphertext. The file's storage path is authenticated: a file moved to another path (another
 * patient's folder) does not decrypt.
 */
const FILE_MAGIC = Buffer.from('enc1');

export function isEncryptedFile(stored: Buffer): boolean {
  return stored.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC);
}

export function encryptFile(plain: Buffer, dek: DataKey, storagePath: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, dek.key, iv);
  cipher.setAAD(Buffer.from(storagePath));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const id = Buffer.from(dek.id);
  return Buffer.concat([FILE_MAGIC, Buffer.from([id.length]), id, iv, cipher.getAuthTag(), ciphertext]);
}

/** The id of the data key that encrypted the file. */
export function dataKeyIdOfFile(stored: Buffer): string {
  if (!isEncryptedFile(stored)) throw new Error('Unknown encrypted file format');
  const at = FILE_MAGIC.length;
  return stored.subarray(at + 1, at + 1 + stored[at]).toString();
}

/** Throws if the file was altered, moved to another path or encrypted with another key. */
export function decryptFile(stored: Buffer, key: Buffer, storagePath: string): Buffer {
  const start = FILE_MAGIC.length + 1 + dataKeyIdOfFile(stored).length;
  const iv = stored.subarray(start, start + IV_BYTES);
  const tag = stored.subarray(start + IV_BYTES, start + IV_BYTES + 16);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(Buffer.from(storagePath));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(stored.subarray(start + IV_BYTES + 16)), decipher.final()]);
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
